/**
 * @file The WebSocket connection to one table, and keeping it alive.
 *
 * Phones can lose a connection while asleep without the page being told. So this class pings the server,
 * checks at once when the page is shown again, and reconnects by itself. The server sends the whole view
 * after every change, so nothing has to be caught up on.
 *
 * It also reloads the page when the server has been updated.
 */

import type { ClientCommand, ClientMsg, RefusalCode, ServerMsg, TableView } from '../shared/protocol.ts'
import { createStore } from './store.ts'

/** The parts of a WebSocket that are used, so that tests can stand in for one. */
export interface SocketLike {
  send(data: string): void
  close(): void
  onmessage: ((event: { data: string }) => void) | null
  onclose: ((event: { code: number }) => void) | null
}

export type Status =
  | 'connecting' | 'live' | 'reconnecting'
  /** Open on another device or tab. */
  | 'replaced'
  | 'gone' | 'full' | 'signed-out' | 'blocked'

/** The last view is kept while reconnecting, so that the table stays on screen. */
export interface ConnectionState { status: Status; view: TableView | null }
/** A message someone sent, such as an emoji. */
export type Said = Extract<ServerMsg, { t: 'said' }>

/** Waits before each retry, in milliseconds. The last one repeats. */
const RETRY_DELAYS = [500, 1000, 2000, 4000, 5000]
const PING_EVERY = 4000
const PONG_WITHIN = 4000
const PONG_WITHIN_ON_WAKE = 2000
const CONNECT_WITHIN = 10_000
/** Closing codes after which it does not retry by itself. They match `CLOSE` in `src/server/hub.ts`. */
const FINAL_CODES: Record<number, Status> = { 4000: 'replaced', 4401: 'signed-out', 4404: 'gone', 4429: 'blocked', 4430: 'full' }
/** Refusals that only mean a tap came twice or a moment late. */
const HARMLESS: readonly RefusalCode[] = ['stale', 'not-your-turn', 'wrong-phase', 'card-not-held']

type Timer = ReturnType<typeof setTimeout> | undefined

/**
 * One table's connection. Components read its state with `subscribe` and `getState`.
 *
 * Call `open` once, and `close` when leaving the table.
 */
export class TableConnection {
  #url: string
  #openSocket: (url: string) => SocketLike
  #reload: () => void
  #store = createStore<ConnectionState>({ status: 'connecting', view: null })
  #socket: SocketLike | null = null
  #failures = 0
  #ids = 0
  #retry: Timer
  #ping: Timer
  #deadline: Timer
  #said = new Set<(m: Said) => void>()
  #refused = new Set<(code: RefusalCode) => void>()

  /**
   * @param code The table's code.
   * @param options Stand-ins for tests.
   */
  constructor(code: string, options: { socket?: (url: string) => SocketLike; reload?: () => void } = {}) {
    this.#url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?table=${code}`
    this.#openSocket = options.socket ?? (url => new WebSocket(url) as SocketLike)
    this.#reload = options.reload ?? (() => location.reload())
  }

  get state() { return this.#store.get() }
  getState = () => this.#store.get()
  subscribe = (fn: () => void) => this.#store.subscribe(fn)
  /** Listens for messages from people at the table. Returns a function that stops listening. */
  onSaid = (fn: (m: Said) => void) => { this.#said.add(fn); return () => { this.#said.delete(fn) } }
  /** Listens for refused requests worth explaining. Returns a function that stops listening. */
  onRefused = (fn: (code: RefusalCode) => void) => { this.#refused.add(fn); return () => { this.#refused.delete(fn) } }

  /** Connects, and starts watching for the page being shown again or the network returning. */
  open() {
    document.addEventListener('visibilitychange', this.#onVisibility)
    window.addEventListener('online', this.#retryNow)
    this.#connect()
  }

  /** Closes the connection and stops retrying. */
  close() {
    document.removeEventListener('visibilitychange', this.#onVisibility)
    window.removeEventListener('online', this.#retryNow)
    this.#dropSocket()
    clearTimeout(this.#retry)
  }

  /** Sends a command if the table is live. Otherwise it is dropped, as it may no longer make sense later. */
  send = (cmd: ClientCommand) => {
    if (this.state.status !== 'live') return
    this.#socket?.send(JSON.stringify({ id: ++this.#ids, cmd } satisfies ClientMsg))
  }

  /** Moves the table back to this tab after another one took it. */
  takeBack = () => {
    this.#setStatus('reconnecting')
    this.#connect()
  }

  /** Changes the status and keeps the view. */
  #setStatus(status: Status) { this.#store.set({ ...this.state, status }) }

  /** Opens a new socket in place of any old one. */
  #connect() {
    this.#dropSocket()
    clearTimeout(this.#retry)
    this.#retry = undefined
    const socket = this.#openSocket(this.#url)
    this.#socket = socket
    socket.onmessage = e => this.#onMessage(JSON.parse(e.data) as ServerMsg)
    socket.onclose = e => this.#onClose(e.code)
    this.#deadline = setTimeout(() => this.#onClose(0), CONNECT_WITHIN)
  }

  /** Closes the socket without treating that as a lost connection. */
  #dropSocket() {
    clearTimeout(this.#ping)
    clearTimeout(this.#deadline)
    this.#deadline = undefined
    if (!this.#socket) return
    this.#socket.onmessage = this.#socket.onclose = null
    this.#socket.close()
    this.#socket = null
  }

  /** Stops if the closing code is final. Otherwise tries again after a wait, which grows with each failure. */
  #onClose(code: number) {
    this.#dropSocket()
    const final = FINAL_CODES[code]
    if (final) return this.#setStatus(final)
    if (this.state.status === 'live') this.#setStatus('reconnecting')
    const delay = RETRY_DELAYS[Math.min(this.#failures++, RETRY_DELAYS.length - 1)]
    this.#retry = setTimeout(() => this.#connect(), delay)
  }

  /** Handles one message. Any message at all shows that the connection works. */
  #onMessage(msg: ServerMsg) {
    clearTimeout(this.#deadline)
    this.#deadline = undefined
    switch (msg.t) {
      case 'hello': return this.#checkVersion(msg.buildId)
      case 'view': {
        const wasLive = this.state.status === 'live'
        this.#failures = 0
        this.#store.set({ status: 'live', view: msg.view })
        if (!wasLive) this.#schedulePing()
        return
      }
      case 'said': return this.#said.forEach(fn => fn(msg))
      case 'refused': return HARMLESS.includes(msg.code) ? undefined : this.#refused.forEach(fn => fn(msg.code))
      case 'replaced':
        this.#dropSocket()
        return this.#setStatus('replaced')
      case 'pong': return
    }
  }

  /** Loads the new version after an update, at most once for each version. */
  #checkVersion(buildId: string) {
    if (buildId === __BUILD_ID__ || buildId === 'dev' || __BUILD_ID__ === 'dev') return
    if (sessionStorage.getItem('reloaded-for') === buildId) return
    sessionStorage.setItem('reloaded-for', buildId)
    this.#reload()
  }

  /** Pings regularly while the page is visible. */
  #schedulePing() {
    clearTimeout(this.#ping)
    if (document.visibilityState === 'hidden') return
    this.#ping = setTimeout(() => {
      this.#checkAlive(PONG_WITHIN)
      this.#schedulePing()
    }, PING_EVERY)
  }

  /** Reconnects at once if nothing is heard in time. */
  #checkAlive(within: number) {
    this.#socket?.send('{"t":"ping"}')
    this.#deadline ??= setTimeout(() => {
      this.#setStatus('reconnecting')
      this.#connect()
    }, within)
  }

  /** Stops checking while the page is hidden, and checks at once when it is shown again. */
  #onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      clearTimeout(this.#ping)
      if (this.state.status === 'live') {
        clearTimeout(this.#deadline)
        this.#deadline = undefined
      }
      return
    }
    if (this.state.status === 'live') {
      this.#checkAlive(PONG_WITHIN_ON_WAKE)
      this.#schedulePing()
    } else this.#retryNow()
  }

  /** Skips the wait if a retry is pending. */
  #retryNow = () => {
    if (this.#retry !== undefined) this.#connect()
  }
}
