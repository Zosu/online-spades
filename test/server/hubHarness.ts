/**
 * @file A real server for testing live tables, with people who connect to it and a clock that tests move.
 *
 * Call `openTable` before each test and `closeTable` after it. The exported variables are replaced each
 * time.
 */

import { PRESETS } from '../../src/shared/face.ts'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, vi } from 'vitest'
import WebSocket from 'ws'
import type { ClientCommand, ServerMsg, TableView } from '../../src/shared/protocol.ts'
import type { Db } from '../../src/server/db.ts'
import { openDb } from '../../src/server/db.ts'
import { createHttp } from '../../src/server/http.ts'
import type { Clock, Hub } from '../../src/server/hub.ts'
import { createHub } from '../../src/server/hub.ts'
import { createProfile } from '../../src/server/profiles.ts'
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts'
import { SUITED } from '../helpers.ts'

/** A clock that moves only when told, running any timers that come due on the way. */
export class FakeClock implements Clock {
  time = 1_000_000
  timers = new Map<number, { at: number; fn: () => void }>()
  ids = 0
  now = () => this.time
  setTimeout = (fn: () => void, ms: number) => { this.timers.set(++this.ids, { at: this.time + ms, fn }); return this.ids }
  clearTimeout = (id: unknown) => { this.timers.delete(id as number) }
  advance(ms: number) {
    const end = this.time + ms
    for (;;) {
      const due = [...this.timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      this.timers.delete(due[0])
      this.time = Math.max(this.time, due[1].at)
      due[1].fn()
    }
    this.time = Math.max(this.time, end)
  }
}

/** Everything the server has logged. */
export const logged: { event: string; [field: string]: unknown }[] = []
export let db: Db, hub: Hub, clock: FakeClock, port: number, code: string
let server: Server
/** People whose devices answer while time passes. */
export const clients: Client[] = []
export const DAY = 86_400_000

/** One person's device, which remembers every message it receives. */
export class Client {
  ws!: WebSocket
  messages: ServerMsg[] = []
  closed: number | null = null
  ids = 0
  person: { id: string; token: string }
  constructor(person: { id: string; token: string }) { this.person = person }

  async open(table = code, headers: Record<string, string> = {}) {
    this.closed = null
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?table=${table}`, { headers: { cookie: `spades=${this.person.token}`, ...headers } })
    this.ws = ws
    ws.on('message', d => this.messages.push(JSON.parse(String(d))))
    ws.on('close', c => { if (this.ws === ws) this.closed = c })
    await new Promise((done, fail) => { ws.once('open', done); ws.once('error', fail) })
    if (!clients.includes(this)) clients.push(this)
    return this
  }
  /** Waits until the server has handled everything sent so far. */
  async sync() {
    const before = this.messages.filter(m => m.t === 'pong').length
    this.ws.send('{"t":"ping"}')
    await vi.waitFor(() => expect(this.messages.filter(m => m.t === 'pong').length).toBeGreaterThan(before), { interval: 2 })
  }
  async latest(): Promise<TableView> {
    await this.sync()
    return this.views().at(-1)!
  }
  views = () => this.messages.flatMap(m => (m.t === 'view' ? [m.view] : []))
  refusals = () => this.messages.flatMap(m => (m.t === 'refused' ? [m.code] : []))
  send(cmd: ClientCommand) { this.ws.send(JSON.stringify({ id: ++this.ids, cmd })) }
  async do(cmd: ClientCommand) { this.send(cmd); return this.latest() }
  /** Loses the connection, and waits for the server to notice. */
  async drop() {
    const timers = clock.ids
    this.ws.terminate()
    await vi.waitFor(() => expect(clock.ids).toBeGreaterThan(timers), { interval: 2 })
  }
  get live() { return this.ws.readyState === WebSocket.OPEN }
}

/** Lets time pass while connected people's devices keep answering. */
export async function pass(ms: number) {
  for (let left = ms; left > 0; left -= 2000) {
    clock.advance(Math.min(left, 2000))
    await Promise.all(clients.filter(c => c.live).map(c => c.sync()))
  }
}

/** Keeps log entries instead of printing them. */
const log = (event: string, fields = {}) => { logged.push({ event, ...fields }) }

/** Starts the server on the current database. Also used to test restarts. */
export async function startServer() {
  hub = createHub({ db, buildId: 'test', clock, deal: () => SUITED, log })
  server = createHttp({ db, tables: hub, distDir: '.', secure: false, log })
  hub.attach(server)
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  port = (server.address() as AddressInfo).port
}
/** Stops the server but keeps the database. */
export function stopServer() {
  hub.close()
  server.close()
  server.closeAllConnections()
}
/** A new player with a device that has not connected yet. */
export const person = (name: string) => {
  const { profile, token } = createProfile(db, name, PRESETS[0])
  return new Client({ id: profile.id, token })
}

export let ann: Client, bob: Client, cat: Client, dan: Client, eve: Client
/** A new table with Ann hosting, the first few of Ann to Dan seated, and Eve watching. */
export async function openTable(seated = 4) {
  clock = new FakeClock()
  db = openDb(':memory:')
  clients.length = 0
  logged.length = 0
  await startServer()
  ;[ann, bob, cat, dan, eve] = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve'].map(person) as [Client, Client, Client, Client, Client]
  code = hub.create(ann.person.id)!
  for (const [seat, c] of [ann, bob, cat, dan].slice(0, seated).entries()) await (await c.open()).do({ t: 'sit', seat: seat as 0 })
  // Anyone may go blind nil, so that a trade can be tested in the first hand.
  await ann.do({ t: 'settings', settings: { ...DEFAULT_SETTINGS, blindNilDeficit: null } })
  await eve.open()
}
/** Stops the server and closes the database. */
export function closeTable() {
  stopServer()
  db.close()
}
/** Stops keeping this person's device awake. */
export const forget = (c: Client) => { clients.splice(clients.indexOf(c), 1) }

/** Ann starts the game. */
export const begin = () => ann.do({ t: 'start' })
/** The four players, by seat. */
export const players = () => [ann, bob, cat, dan]
