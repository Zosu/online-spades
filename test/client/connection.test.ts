// @vitest-environment jsdom
/**
 * @file The connection to a table: retries, waking phones, updates and final closing codes. Time is faked.
 */

import { beforeEach, expect, test, vi } from 'vitest'
import type { SocketLike } from '../../src/client/connection.ts'
import { TableConnection } from '../../src/client/connection.ts'
import type { ServerMsg, TableView } from '../../src/shared/protocol.ts'

/** Stands in for a WebSocket. Tests decide what it receives and when it fails. */
class FakeSocket implements SocketLike {
  static all: FakeSocket[] = []
  sent: { t?: string; id?: number; cmd?: unknown }[] = []
  closed = false
  onmessage: SocketLike['onmessage'] = null
  onclose: SocketLike['onclose'] = null
  url: string
  constructor(url: string) { this.url = url; FakeSocket.all.push(this) }
  send(data: string) { this.sent.push(JSON.parse(data)) }
  close() { this.closed = true }
  receive(msg: ServerMsg) { this.onmessage?.({ data: JSON.stringify(msg) }) }
  fail(code = 1006) { this.onclose?.({ code }) }
  get pings() { return this.sent.filter(m => m.t === 'ping').length }
}

const view = { code: 'ABCDE' } as TableView
/** The newest socket. */
const last = () => FakeSocket.all.at(-1)!
const reload = vi.fn()
let visible = true
/** Hides or shows the page, as a phone does when it sleeps or wakes. */
const setVisible = (v: boolean) => { visible = v; document.dispatchEvent(new Event('visibilitychange')) }

const opened: TableConnection[] = []

/** Opens a connection to a table. */
function connect() {
  const c = new TableConnection('ABCDE', { socket: url => new FakeSocket(url), reload })
  c.open()
  opened.push(c)
  return c
}
/** Opens a connection that has received its first view. */
function live() {
  const c = connect()
  last().receive({ t: 'hello', buildId: 'test' })
  last().receive({ t: 'view', view })
  return c
}

beforeEach(() => {
  vi.useFakeTimers()
  reload.mockClear()
  FakeSocket.all = []
  visible = true
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (visible ? 'visible' : 'hidden') })
  return () => {
    for (const c of opened.splice(0)) c.close()
    vi.useRealTimers()
  }
})

test('becomes live with the first view', () => {
  const c = connect()
  expect([c.state, last().url]).toEqual([{ status: 'connecting', view: null }, 'ws://localhost:3000/ws?table=ABCDE'])
  last().receive({ t: 'view', view })
  expect(c.state).toEqual({ status: 'live', view })
})

test('retries after 0.5, 1, 2, 4 then every 5 seconds, keeping the last view', () => {
  const c = live()
  for (const wait of [500, 1000, 2000, 4000, 5000, 5000]) {
    last().fail()
    expect(c.state).toEqual({ status: 'reconnecting', view })
    const before = FakeSocket.all.length
    vi.advanceTimersByTime(wait - 1)
    expect(FakeSocket.all).toHaveLength(before)
    vi.advanceTimersByTime(1)
    expect(FakeSocket.all).toHaveLength(before + 1)
  }
  last().receive({ t: 'view', view })
  last().fail()
  vi.advanceTimersByTime(500)
  expect(FakeSocket.all).toHaveLength(8)
})

test('a phone waking with a dead socket reconnects within 2 seconds', () => {
  const c = live()
  setVisible(false)
  vi.advanceTimersByTime(60_000)
  const dead = last()
  setVisible(true)
  expect(dead.pings).toBeGreaterThan(0)
  vi.advanceTimersByTime(2000)
  expect([dead.closed, FakeSocket.all.length, c.state.status]).toEqual([true, 2, 'reconnecting'])
  last().receive({ t: 'view', view })
  expect(c.state.status).toBe('live')
})

test('a phone waking with a working socket keeps it', () => {
  live()
  setVisible(false)
  setVisible(true)
  last().receive({ t: 'pong' })
  vi.advanceTimersByTime(2000)
  expect(FakeSocket.all).toHaveLength(1)
})

test('waking or coming back online retries at once', () => {
  live()
  for (let i = 0; i < 5; i++) { last().fail(); vi.advanceTimersByTime(5000) }
  last().fail()
  const before = FakeSocket.all.length
  window.dispatchEvent(new Event('online'))
  expect(FakeSocket.all).toHaveLength(before + 1)
})

test('a connection that stops answering is replaced while the page is open', () => {
  live()
  vi.advanceTimersByTime(8000)
  expect(FakeSocket.all).toHaveLength(2)
})

test('a replaced tab stays out of the way until asked to take back control', () => {
  const c = live()
  last().receive({ t: 'replaced' })
  last().fail(4000)
  setVisible(false)
  setVisible(true)
  window.dispatchEvent(new Event('online'))
  vi.advanceTimersByTime(60_000)
  expect([c.state.status, FakeSocket.all.length]).toEqual(['replaced', 1])
  c.takeBack()
  expect(FakeSocket.all).toHaveLength(2)
})

test.each([[4404, 'gone'], [4430, 'full'], [4401, 'signed-out'], [4429, 'blocked']])(
  'close code %i means %s and is not retried', (code, status) => {
    const c = connect()
    last().fail(code)
    vi.advanceTimersByTime(60_000)
    expect([c.state.status, FakeSocket.all.length]).toEqual([status, 1])
  })

test('commands sent while not live are dropped, not saved for later', () => {
  const c = live()
  c.send({ t: 'start' })
  expect(last().sent).toEqual([{ id: 1, cmd: { t: 'start' } }])
  last().fail()
  c.send({ t: 'stand' })
  vi.advanceTimersByTime(500)
  last().receive({ t: 'view', view })
  expect(last().sent).toEqual([])
})

test('reloads once for a new version, and not again if that did not help', () => {
  connect()
  last().receive({ t: 'hello', buildId: 'newer' })
  connect()
  last().receive({ t: 'hello', buildId: 'newer' })
  expect(reload).toHaveBeenCalledTimes(1)
  last().receive({ t: 'hello', buildId: 'newest' })
  expect(reload).toHaveBeenCalledTimes(2)
})

test('passes on messages, and refusals that matter', () => {
  const c = live()
  const said = vi.fn(), refused = vi.fn()
  c.onSaid(said)
  c.onRefused(refused)
  last().receive({ t: 'said', from: 'x', kind: 'emoji', index: 1 })
  expect(said).toHaveBeenCalledWith({ t: 'said', from: 'x', kind: 'emoji', index: 1 })
  for (const code of ['stale', 'not-your-turn', 'wrong-phase', 'card-not-held', 'taken'] as const) last().receive({ t: 'refused', id: 1, code })
  expect(refused.mock.calls).toEqual([['taken']])
})

test('closing stops everything', () => {
  const c = live()
  c.close()
  vi.advanceTimersByTime(60_000)
  expect([last().closed, FakeSocket.all.length]).toEqual([true, 1])
})
