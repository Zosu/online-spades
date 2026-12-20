/**
 * @file Live tables over real WebSockets: joining, dropping, hosting, limits and restarts. Time is faked.
 */

import { PRESETS } from '../../src/shared/face.ts'
import { connect } from 'node:net'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import WebSocket from 'ws'
import { loadTables, saveTable } from '../../src/server/db.ts'
import { claimProfile, updateProfile } from '../../src/server/profiles.ts'
import { getStats } from '../../src/server/stats.ts'
import { newTable } from '../../src/server/table.ts'
import type { GameAction } from '../../src/shared/hand.ts'
import type { Settings } from '../../src/shared/settings.ts'
import {
  Client, DAY, ann, begin, bob, cat, clients, clock, closeTable, code, dan, db, eve, forget, hub, logged,
  openTable, pass, person, players, port, startServer, stopServer,
} from './hubHarness.ts'

beforeEach(() => openTable())
afterEach(closeTable)

test('everyone sees a change, starting with a greeting', async () => {
  await begin()
  expect(eve.messages[0]).toEqual({ t: 'hello', buildId: 'test' })
  expect((await eve.latest()).phase).toBe('playing')
  expect((await dan.latest()).seats.map(s => s.player?.name)).toEqual(['Ann', 'Bob', 'Cat', 'Dan'])
})

test('a short drop does not pause, a longer one does', async () => {
  await begin()
  await dan.drop()
  await pass(4000)
  expect((await ann.latest()).missing).toEqual([])
  await pass(1000)
  expect((await ann.latest()).missing).toEqual([{ seat: 3, why: 'disconnected' }])
  await dan.open()
  expect((await ann.latest()).missing).toEqual([])
})

test('a connection that goes silent is dropped', async () => {
  dan.ws.pause()
  forget(dan)
  await pass(20_000)
  expect((await ann.latest()).missing).toEqual([{ seat: 3, why: 'disconnected' }])
})

test('hosting passes after 30 seconds and returns', async () => {
  await ann.drop()
  await pass(28_000)
  expect((await bob.latest()).seats[0]!.isHost).toBe(true)
  await pass(2000)
  expect((await bob.latest()).seats[1]!.isHost).toBe(true)
  await ann.open()
  expect((await bob.latest()).seats[0]!.isHost).toBe(true)
})

test('if everyone was away, the first player back hosts until the owner returns', async () => {
  for (const c of [...players(), eve]) await c.drop()
  clock.advance(60_000)
  await cat.open()
  expect((await cat.latest()).you.isHost).toBe(true)
  await ann.open()
  expect((await cat.latest()).you.isHost).toBe(false)
})

test('sending the same play twice plays once', async () => {
  const { hand } = await begin()
  for (const c of players()) await c.do({ t: 'act', handId: hand!.handId, action: { type: 'look' } })
  for (let i = 0; i < 4; i++) {
    const c = players()[(await ann.latest()).hand!.turn]!
    await c.do({ t: 'act', handId: hand!.handId, action: { type: 'bid', tricks: 1 } })
  }
  const turn = (await ann.latest()).hand!.turn
  const c = players()[turn]!
  const card = (await c.latest()).hand!.legal[0]!
  c.send({ t: 'act', handId: hand!.handId, action: { type: 'play', card } })
  const after = await c.do({ t: 'act', handId: hand!.handId, action: { type: 'play', card } })
  expect([after.seats[turn]!.cardCount, c.refusals()]).toEqual([12, ['not-your-turn']])
})

test('starting twice deals once', async () => {
  ann.send({ t: 'start' })
  const first = await ann.latest()
  const second = await ann.do({ t: 'start' })
  expect([second.hand!.handId, ann.refusals()]).toEqual([first.hand!.handId, ['stale']])
})

test('when two people claim a seat, one gets it and the other is told', async () => {
  const fay = await person('Fay').open()
  await dan.do({ t: 'stand' })
  eve.send({ t: 'sit', seat: 3 })
  fay.send({ t: 'sit', seat: 3 })
  const [e, f] = [await eve.latest(), await fay.latest()]
  expect([e.you.seat, f.you.seat].filter(s => s === 3)).toHaveLength(1)
  expect([...eve.refusals(), ...fay.refusals()]).toEqual(['taken'])
})

test('a second tab replaces the first without a pause', async () => {
  const tab = await new Client(dan.person).open()
  expect((await tab.latest()).you.seat).toBe(3)
  await vi.waitFor(() => expect(dan.closed).toBe(4000))
  expect(dan.messages.at(-1)).toEqual({ t: 'replaced' })
  await pass(6000)
  expect((await ann.latest()).missing).toEqual([])
})

test('a restart mid-hand resumes the same cards, turn and seats', async () => {
  await begin()
  await ann.do({ t: 'act', handId: (await ann.latest()).hand!.handId, action: { type: 'look' } })
  const before = await ann.latest()
  stopServer()
  await startServer()
  await ann.open()
  expect((await ann.latest()).missing).toHaveLength(3)
  for (const c of [bob, cat, dan, eve]) await c.open()
  expect(await ann.latest()).toEqual(before)
})

test('if saving fails nobody is told and nothing changes', async () => {
  const before = await bob.latest()
  const silence = vi.spyOn(console, 'error').mockImplementation(() => {})
  db.exec("CREATE TRIGGER full BEFORE UPDATE ON tables BEGIN SELECT RAISE(ABORT, 'disk full'); END")
  await begin()
  expect(ann.refusals()).toEqual(['server-error'])
  expect(await bob.latest()).toEqual(before)
  db.exec('DROP TRIGGER full')
  expect((await begin()).phase).toBe('playing')
  silence.mockRestore()
})

test('messages reach everyone, but spectators cannot send phrases', async () => {
  await ann.do({ t: 'say', kind: 'phrase', index: 1 })
  await eve.do({ t: 'say', kind: 'emoji', index: 2 })
  await eve.do({ t: 'say', kind: 'phrase', index: 1 })
  await bob.sync()
  expect(bob.messages.filter(m => m.t === 'said')).toEqual([
    { t: 'said', from: ann.person.id, kind: 'phrase', index: 1 }, { t: 'said', from: eve.person.id, kind: 'emoji', index: 2 },
  ])
  expect(eve.refusals()).toEqual(['not-allowed'])
})

test('at most five messages in five seconds', async () => {
  for (let i = 0; i < 6; i++) await ann.do({ t: 'say', kind: 'emoji', index: 0 })
  expect(ann.refusals()).toEqual(['too-fast'])
  await pass(5000)
  await ann.do({ t: 'say', kind: 'emoji', index: 0 })
  expect(ann.refusals()).toHaveLength(1)
})

test('a flood of commands is refused', async () => {
  for (let i = 0; i < 40; i++) ann.send({ t: 'stand' })
  await ann.sync()
  expect(ann.refusals()).toContain('too-fast')
})

test('only 20 people can watch, but players can always return', async () => {
  for (let i = 0; i < 19; i++) await person(`P${i}`).open()
  const late = await person('Late').open()
  await vi.waitFor(() => expect(late.closed).toBe(4430))
  await dan.drop()
  await dan.open()
  expect((await dan.latest()).you.seat).toBe(3)
})

test('refuses strangers, unknown tables, guessing and other sites', async () => {
  const stranger = await new Client({ id: 'x', token: 'bad' }).open()
  await vi.waitFor(() => expect(stranger.closed).toBe(4401))
  const lost = person('Lost')
  for (let i = 0; i < 30; i++) {
    await lost.open('ZZZZZ')
    await vi.waitFor(() => expect(lost.closed).toBe(4404), { interval: 2 })
  }
  await lost.open('ZZZZZ')
  await vi.waitFor(() => expect(lost.closed).toBe(4429))
  await expect(person('Evil').open(code, { origin: 'https://evil.example' })).rejects.toThrow('403')
})

test.each(['//', '/other', '/ws?table=%'])('a malformed or abandoned connection to %s does not stop the server', async path => {
  for (let i = 0; i < 5; i++) {
    const socket = connect(port, '127.0.0.1')
    socket.on('error', () => {})
    await new Promise(done => socket.once('connect', done))
    socket.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`)
    if (i % 2) socket.resetAndDestroy()
    else await new Promise(done => { socket.once('data', done); socket.once('close', done) })
    socket.destroy()
  }
  expect((await ann.latest()).code).toBe(code)
})

test('nonsense does not disturb the table', async () => {
  for (const bad of ['{', 'null', '[]', '{"id":1}', '{"id":1,"cmd":{"t":"sit","seat":9}}']) ann.ws.send(bad)
  await ann.sync()
  expect(new Set(ann.refusals())).toEqual(new Set(['bad-message']))
  eve.ws.send('x'.repeat(5000))
  await vi.waitFor(() => expect(eve.closed).toBe(1009))
  expect((await bob.latest()).seats[0]!.player?.name).toBe('Ann')
})

test('tables idle for 7 days are deleted, but not while in use', async () => {
  const now = clock.now()
  saveTable(db, newTable('OLDAA', now - 7 * DAY - 1))
  saveTable(db, newTable('NEWAA', now - 6 * DAY))
  stopServer()
  await startServer()
  expect(loadTables(db).map(t => t.code).sort()).toEqual(['NEWAA', code].sort())
  clients.length = 0
  await ann.open()
  for (let d = 0; d < 8; d++) {
    clock.time += DAY
    await ann.sync()
    clock.advance(0)
    await ann.sync()
  }
  expect(loadTables(db).map(t => t.code)).toEqual([code])
})

test('a new name shows at once, and the home page lists my tables', async () => {
  updateProfile(db, ann.person.id, { name: 'Anna', face: PRESETS[1] })
  hub.refreshPlayer(ann.person.id)
  expect((await bob.latest()).seats[0]!.player).toMatchObject({ name: 'Anna', face: PRESETS[1] })
  expect([hub.seatedAt(ann.person.id), hub.seatedAt(eve.person.id)]).toEqual([[{ code, phase: 'lobby' }], []])
  expect([hub.sharesTable(ann.person.id, eve.person.id), hub.sharesTable(ann.person.id, 'other')]).toEqual([true, false])
})

test("replacing a player code disconnects that person's other device", async () => {
  const profile = db.prepare('SELECT code FROM profiles WHERE id = ?').get(dan.person.id)!
  const phone = claimProfile(db, profile.code as string)!
  hub.signOut(dan.person.id, phone.token)
  await vi.waitFor(() => expect(dan.closed).toBe(4401))
})

/** A hostile client: it speaks just enough WebSocket to connect, and ignores requests to close. */
async function hostile(token = '', address = '127.0.0.1') {
  const socket = connect(port, '127.0.0.1')
  const state = { closed: false, reply: '' }
  socket.on('error', () => {})
  socket.on('close', () => { state.closed = true })
  socket.on('data', d => { state.reply ||= String(d).split('\r\n')[0]! })
  socket.write(`GET /ws?table=${code} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nX-Forwarded-For: ${address}\r\nCookie: spades=${token}\r\n\r\n`)
  await vi.waitFor(() => expect(state.reply).not.toBe(''), { interval: 2 })
  return {
    state,
    end: () => socket.destroy(),
    /** Sends a short text frame with an all-zero mask. */
    send: (text: string) => socket.write(Buffer.concat([Buffer.from([0x81, 0x80 | text.length, 0, 0, 0, 0]), Buffer.from(text)])),
  }
}

test('a signed-out device that refuses to leave can do nothing, and is cut off', async () => {
  const thief = await hostile(dan.person.token)
  hub.signOut(dan.person.id, 'another-device')
  thief.send('{"id":1,"cmd":{"t":"stand"}}')
  await new Promise(done => setTimeout(done, 100))
  expect((await ann.latest()).seats[3]!.player?.name).toBe('Dan')
  await vi.waitFor(() => expect(thief.state.closed).toBe(true), { timeout: 3000 })
})

test.each([
  ['messages', (c: Client) => c.ws.send('{"t":"ping"}')],
  ['protocol pongs', (c: Client) => c.ws.pong()],
])('a flood of %s ends the connection', async (_, flood) => {
  for (let i = 0; i < 200; i++) flood(dan)
  await vi.waitFor(() => expect(dan.closed).not.toBeNull())
  expect(dan.messages.filter(m => m.t === 'pong').length).toBeLessThanOrEqual(110)
  clock.advance(1000)
  await dan.open()
  expect((await dan.latest()).you.seat).toBe(3)
})

test('a steady flood of protocol pings ends the connection', async () => {
  // Sudden bursts are already stopped by the ws library, so these go in small groups.
  let answered = 0
  dan.ws.on('pong', () => { answered++ })
  for (let sent = 20; sent <= 200 && dan.live; sent += 20) {
    for (let i = 0; i < 20; i++) dan.ws.ping()
    await vi.waitFor(() => expect(answered >= sent || !dan.live).toBe(true), { interval: 2 })
  }
  await vi.waitFor(() => expect(dan.closed).not.toBeNull())
})

test('rejoining over and over is refused for a while, and the app will try again', async () => {
  for (let i = 0; i < 20; i++) await eve.open()
  await vi.waitFor(() => expect(eve.closed).toBe(1013))
  await pass(10_000)
  await eve.open()
  expect((await eve.latest()).code).toBe(code)
})

test('one address can hold 60 connections', async () => {
  const held = await Promise.all(Array.from({ length: 60 }, () => hostile('', '203.0.113.7')))
  const extra = await hostile('', '203.0.113.7')
  const elsewhere = await hostile('', '203.0.113.8')
  expect([extra.state.reply, elsewhere.state.reply]).toEqual(['HTTP/1.1 429 Too Many Requests', 'HTTP/1.1 101 Switching Protocols'])
  for (const h of held) h.end()
  await vi.waitFor(async () => {
    const again = await hostile('', '203.0.113.7')
    again.end()
    expect(again.state.reply).toContain('101')
  })
})

test('one address can connect 300 times a minute', async () => {
  for (let i = 0; i < 300; i++) (await hostile('', '203.0.113.7')).end()
  expect((await hostile('', '203.0.113.7')).state.reply).toContain('429')
  clock.advance(60_000)
  expect((await hostile('', '203.0.113.7')).state.reply).toContain('101')
})

test('the log tells the story of a drop', async () => {
  await begin()
  const table = code
  const name = `Dan#${dan.person.id.slice(0, 8)}`
  logged.length = 0
  await dan.drop()
  await pass(5000)
  await dan.open()
  await dan.sync()
  expect(logged).toEqual([
    { event: 'left', table, player: name, seat: 3, code: 1006, seconds: 0 },
    { event: 'paused', table, missing: '3:disconnected' },
    { event: 'joined', table, player: name, seat: 3, device: 'unknown' },
    { event: 'resumed', table },
  ])
})

test('the log records silent connections, new hosts, second devices and turned-away visitors', async () => {
  logged.length = 0
  ann.ws.pause()
  forget(ann)
  await pass(44_000)
  await new Client(bob.person).open()
  const lost = await person('Lost').open('ZZZZZ')
  await vi.waitFor(() => expect(lost.closed).toBe(4404))
  const events = logged.map(l => l.event)
  for (const e of ['silent', 'left', 'host', 'replaced', 'turned-away']) expect(events).toContain(e)
  expect(logged.find(l => l.event === 'host')!.player).toMatch(/^Bob#/)
  expect(logged.find(l => l.event === 'turned-away')).toMatchObject({ why: 'noTable', player: expect.stringMatching(/^Lost#/) })
})

test('the log records actions and refusals, but never a hand', async () => {
  const { hand } = await begin()
  logged.length = 0
  for (const c of players()) await c.do({ t: 'act', handId: hand!.handId, action: { type: 'look' } })
  const { turn } = (await ann.latest()).hand!
  await players()[turn]!.do({ t: 'act', handId: hand!.handId, action: { type: 'bid', tricks: 4 } })
  await players()[turn]!.do({ t: 'act', handId: hand!.handId, action: { type: 'bid', tricks: 4 } })
  expect(logged.slice(-2)).toEqual([
    expect.objectContaining({ event: 'command', seat: turn, cmd: 'act', type: 'bid', tricks: 4 }),
    expect.objectContaining({ event: 'refused', seat: turn, cmd: 'act', type: 'bid', tricks: 4, why: 'not-your-turn' }),
  ])
  expect(JSON.stringify(logged)).not.toMatch(/"[2-9TJQKA][HSDC]"/)
})

test('a refused play is logged without its card, which is still in a hand', async () => {
  const { hand } = await begin()
  await ann.do({ t: 'act', handId: hand!.handId, action: { type: 'play', card: 'AH' } })
  const line = logged.find(l => l.event === 'refused')
  expect(line).toMatchObject({ cmd: 'act', type: 'play', why: 'wrong-phase' })
  expect(line!.card).toBeUndefined()
})

test('results are recorded', async () => {
  let view = await begin()
  const { handId } = view.hand!
  for (const c of players()) await c.do({ t: 'act', handId, action: { type: 'look' } })
  for (view = await ann.latest(); view.hand; view = await ann.latest()) {
    const c = players()[view.hand.turn]!
    const mine = (await c.latest()).hand!
    clock.time += 100
    await c.do({ t: 'act', handId, action: mine.phase === 'bidding' ? { type: 'bid', tricks: mine.turn === 1 ? 13 : 0 } : { type: 'play', card: mine.legal[0]! } })
  }
  expect(view.scores).toEqual([200, 230])
  expect(logged.find(l => l.event === 'hand-scored')).toMatchObject({ table: code, hand: 1, bids: '0 13 0 0', tricks: '0 13 0 0', scores: '200 230' })
  expect(getStats(db, bob.person.id)).toMatchObject({ hands: 1, contracts: 1, contractsMade: 1 })
  expect(getStats(db, ann.person.id)).toMatchObject({ hands: 1, nils: 1, nilsMade: 1 })
})

// Trading

/** Ann goes blind nil and everyone else bids 3, so Ann and Cat must trade. */
async function beginTrade() {
  const handId = (await begin()).hand!.handId
  const act = (c: Client, action: GameAction) => c.do({ t: 'act', handId, action })
  await act(ann, { type: 'blind' })
  for (const c of [bob, cat, dan]) await act(c, { type: 'look' })
  // The first dealer is random. Ann's blind nil is announced by itself when her turn comes.
  for (let i = 0; i < 3; i++) await act(players()[(await ann.latest()).hand!.turn]!, { type: 'bid', tricks: 3 })
  expect((await ann.latest()).hand!.phase).toBe('trading')
  return act
}

test('a restart halfway through a trade carries on', async () => {
  const act = await beginTrade()
  await act(ann, { type: 'trade', card: 'AH' })
  stopServer()
  await startServer()
  for (const c of players()) await c.open()
  expect((await cat.latest()).hand).toMatchObject({ phase: 'trading', choosing: [2] })
  await act(cat, { type: 'trade', card: '2D' })
  expect((await ann.latest()).hand).toMatchObject({ phase: 'playing', received: '2D' })
  expect((await cat.latest()).hand).toMatchObject({ received: 'AH' })
})

test('a double tap trades once', async () => {
  const act = await beginTrade()
  const { handId } = (await ann.latest()).hand!
  ann.send({ t: 'act', handId, action: { type: 'trade', card: 'AH' } })
  ann.send({ t: 'act', handId, action: { type: 'trade', card: 'KH' } })
  await act(cat, { type: 'trade', card: '2D' })
  expect((await ann.latest()).hand!.received).toBe('2D')
  expect((await cat.latest()).hand!.received).toBe('AH')
  expect(ann.refusals()).toEqual(['wrong-phase'])
})

test('trades are logged without the card, accepted or refused', async () => {
  const act = await beginTrade()
  logged.length = 0
  await act(ann, { type: 'trade', card: 'AH' })
  await act(ann, { type: 'trade', card: 'KH' })
  await act(cat, { type: 'trade', card: '2D' })
  expect(logged.map(l => [l.event, l.type])).toEqual([['command', 'trade'], ['refused', 'trade'], ['command', 'trade']])
  expect(JSON.stringify(logged)).not.toMatch(/"[2-9TJQKA][HSDC]"/)
})

test('a hand saved before trading existed plays on without it', async () => {
  const { handId } = (await begin()).hand!
  stopServer()
  const t = loadTables(db).find(x => x.code === code)!
  delete (t.settings as Partial<Settings>).blindNilTrade
  delete (t.game!.settings as Partial<Settings>).blindNilTrade
  saveTable(db, t)
  await startServer()
  for (const c of players()) await c.open()
  for (const c of players()) {
    const { turn } = (await c.latest()).hand!
    expect(turn).toBeDefined()
    await c.do({ t: 'act', handId, action: { type: 'blind' } })
  }
  expect((await ann.latest()).hand).toMatchObject({ phase: 'playing', choosing: [] })
})
