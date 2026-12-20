/**
 * @file Bots at live tables: their timing, pauses, and people taking over.
 */

import { afterEach, expect, test, vi } from 'vitest'
import { botToAct } from '../../src/server/botTurn.ts'
import { loadTables, saveTable } from '../../src/server/db.ts'
import { getStats } from '../../src/server/stats.ts'
import type { TableState } from '../../src/server/table.ts'
import type { Seat } from '../../src/shared/hand.ts'
import type { BotLevel } from '../../src/shared/protocol.ts'
import type { Client } from './hubHarness.ts'
import { ann, bob, cat, clock, closeTable, code, dan, DAY, db, eve, forget, hub, logged, openTable, pass, person, startServer, stopServer } from './hubHarness.ts'

afterEach(closeTable)

/** The table as last saved. */
const saved = (): TableState => loadTables(db).find(t => t.code === code)!
/** Ann adds a bot. */
const addBot = (seat: number, level: BotLevel = 'medium') => ann.do({ t: 'bot', seat: seat as Seat, level })
/** Everything that changes when someone acts, for noticing that a bot has. */
const progress = (t: TableState) => {
  const hand = t.game?.hand
  return hand ? [hand.looked, hand.bids, hand.hands, hand.turn] : null
}

/** Ann with three bots, and Eve watching. */
async function openSolo() {
  await openTable(1)
  for (const seat of [1, 2, 3]) await addBot(seat)
  await ann.do({ t: 'start' })
}

/** Moves the game on by one action: a bot's, or a simple one from a person. */
async function step(people: Client[] = [ann, bob, cat, dan, eve]) {
  const t = saved()
  const { hand } = t.game!
  if (!hand) return ann.do({ t: 'deal', handNumber: t.game!.handNumber })
  if (botToAct(t) !== null) return pass(1000)
  const unsure = t.seats.findIndex((s, i) => !s.bot && !hand.looked[i])
  const at = unsure === -1 ? hand.turn : unsure
  const who = people.find(p => p.person.id === t.seats[at]!.occupant)!
  const mine = (await who.latest()).hand!
  clock.time += 50
  await who.do({
    t: 'act', handId: mine.handId,
    action: mine.mustChoose ? { type: 'look' } : mine.phase === 'bidding' ? { type: 'bid', tricks: Math.min(1, mine.maxBid!) } : { type: 'play', card: mine.legal[0]! },
  })
}
/** Plays on until `done`, and returns the saved table. */
async function playUntil(done: (t: TableState) => boolean, people?: Client[]) {
  for (let i = 0; i < 300; i++) {
    if (done(saved())) return saved()
    await step(people)
  }
  throw new Error('The game never got there')
}
/** Whether the first hand is finished. */
const handOver = (t: TableState) => t.game!.handNumber === 1
/** Everyone has looked, and a bot is about to bid or play. */
const botOnTurn = (t: TableState) => t.game!.hand!.looked.every(Boolean) && botToAct(t) !== null

/** Four people mid-hand, then Dan's connection is lost and a bot plays for him. */
async function botForDan(level: BotLevel = 'medium') {
  await openTable()
  await ann.do({ t: 'start' })
  await playUntil(t => t.game!.hand!.phase === 'playing' && t.game!.hand!.hands[3]!.length < 12)
  forget(dan)
  await dan.drop()
  await pass(6000)
  await addBot(3, level)
}

test('one person and three bots play a whole hand, then wait for the next deal', async () => {
  await openSolo()
  await playUntil(handOver)
  const after = saved()
  await pass(20_000)
  expect(saved().game).toEqual(after.game)
  expect(ann.refusals()).toEqual([])
})

test('a bot waits 1 second to act, and 2 to lead after a trick', async () => {
  await openSolo()
  await pass(999)
  expect(saved().game!.hand!.looked[1]).toBe(false)
  await pass(1)
  expect(saved().game!.hand!.looked[1]).toBe(true)

  const t = await playUntil(({ game }) => game!.hand?.lastTrick != null && game!.hand.trick.plays.length === 0 && game!.hand.turn !== 0)
  await pass(1999)
  expect(progress(saved())).toEqual(progress(t))
  await pass(1)
  expect(saved().game!.hand!.trick.plays).toHaveLength(1)
})

test("someone joining does not restart a bot's wait", async () => {
  await openSolo()
  await pass(600)
  await person('Fay').open()
  await pass(400)
  expect(saved().game!.hand!.looked[1]).toBe(true)
})

test('a person who takes the seat while the bot is thinking keeps the turn', async () => {
  await openSolo()
  const t = await playUntil(botOnTurn)
  const { turn } = t.game!.hand!
  await pass(500)
  await eve.do({ t: 'sit', seat: turn })
  expect(saved().seats[turn]!.occupant).toBe(eve.person.id)
  await pass(10_000)
  expect(progress(saved())).toEqual(progress(t))
  await playUntil(handOver)
})

test('a returning player gets the seat back while the bot is thinking', async () => {
  await botForDan()
  const t = await playUntil(x => botToAct(x) === 3)
  await pass(500)
  await dan.open()
  await pass(10_000)
  expect(saved().seats[3]).toMatchObject({ occupant: dan.person.id, reservedFor: null })
  expect(progress(saved())).toEqual(progress(t))
  expect((await dan.latest()).hand!.hands[3]).toEqual(t.game!.hand!.hands[3])
  await playUntil(handOver)
})

test('bots stop while the game is paused and carry on afterwards', async () => {
  await openSolo()
  forget(ann)
  await ann.drop()
  await pass(6000)
  const paused = progress(saved())
  await pass(60_000)
  expect(progress(saved())).toEqual(paused)
  await ann.open()
  await playUntil(handOver)
})

test('a restart mid-hand carries on once the people are back', async () => {
  await openSolo()
  const t = await playUntil(botOnTurn)
  stopServer()
  await startServer()
  clock.advance(10_000)
  expect(progress(saved())).toEqual(progress(t))
  await ann.open()
  await playUntil(handOver)
})

test('a hand saved by the previous version can be finished by a hard bot', async () => {
  await openTable()
  await ann.do({ t: 'start' })
  const t = await playUntil(({ game }) => game!.hand!.hands[3]!.length < 8)
  stopServer()
  saveTable(db, JSON.parse(JSON.stringify(t, (key, value) => (['played', 'bot', 'statsOff'].includes(key) ? undefined : value))))
  expect(saved().game!.hand!.played).toBeUndefined()
  await startServer()
  forget(dan)
  for (const c of [ann, bob, cat]) await c.open()
  await addBot(3, 'hard')
  await playUntil(handOver)
  expect(logged.filter(l => l.event === 'bot-fallback')).toEqual([])
})

test('with everyone gone, no bot acts for a week and the table is then deleted', async () => {
  await openSolo()
  for (const c of [ann, eve]) {
    forget(c)
    await c.drop()
  }
  clock.advance(6000)
  const left = progress(saved())
  clock.advance(6 * DAY)
  expect(progress(saved())).toEqual(left)
  clock.advance(2 * DAY)
  expect(saved()).toBeUndefined()
})

test('a failed save is tried again after 3 seconds', async () => {
  await openSolo()
  const silence = vi.spyOn(console, 'error').mockImplementation(() => {})
  db.exec("CREATE TRIGGER full BEFORE UPDATE ON tables BEGIN SELECT RAISE(ABORT, 'disk full'); END")
  await pass(1000)
  db.exec('DROP TRIGGER full')
  expect(silence).toHaveBeenCalled()
  silence.mockRestore()
  await pass(2999)
  expect(saved().game!.hand!.looked[1]).toBe(false)
  await pass(1)
  expect(saved().game!.hand!.looked[1]).toBe(true)
})

test("a game with bots changes nobody's statistics, but its results are still logged", async () => {
  await openSolo()
  const { game } = await playUntil(handOver)
  expect(getStats(db, ann.person.id)).toMatchObject({ hands: 0, contracts: 0, nils: 0 })
  expect(logged.find(l => l.event === 'hand-scored')).toMatchObject({ table: code, hand: 1, scores: game!.scores.join(' ') })
})

test('the home page still lists a table where a bot is holding my seat', async () => {
  await botForDan()
  expect(hub.seatedAt(dan.person.id)).toEqual([{ code, phase: 'playing' }])
})

test('the log names the bot and never shows a card still in a hand', async () => {
  await openSolo()
  const t = await playUntil(({ game }) => game!.hand!.hands[0]!.length === 10)
  const { hand } = t.game!
  expect(logged.find(l => l.cmd === 'act' && l.seat === 1)).toMatchObject({ player: 'Chip#bot', level: 'medium' })
  const shown = logged.flatMap(l => (l.card ? [l.card] : []))
  const onTable = [...hand!.played!.flatMap(x => x.plays), ...hand!.trick.plays].map(p => p.card)
  expect(shown).toEqual(onTable)
  expect(JSON.stringify(logged.filter(l => !l.card))).not.toMatch(/"[2-9TJQKA][HSDC]"/)
})
