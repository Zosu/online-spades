/**
 * @file Which bot acts next, what it may know, and replacing a choice that breaks the rules.
 */

import { expect, test, vi } from 'vitest'
import { rankOf, sortHand } from '../../src/shared/cards.ts'
import { SEATS } from '../../src/shared/hand.ts'
import { BOT_LEVELS } from '../../src/shared/protocol.ts'
import { botAction, botToAct } from '../../src/server/botTurn.ts'
import type { TableState } from '../../src/server/table.ts'
import { botTable, random, runBots } from './botHelpers.ts'
import { actAs, allBid, allLooked, annAndBots, finishHand, occupants, playing, run } from './driver.ts'

/** Ann's game against three bots, just dealt. */
const started = () => run(annAndBots(), 'ann', { t: 'start' })

test('a bot looks before bidding, without waiting for its turn', () => {
  expect(started().game!.hand!.turn).toBe(0)
  expect(botToAct(started())).toBe(1)
  expect(botAction(started(), 1)).toEqual({ action: { type: 'look' }, fellBack: null })
})

test('nothing to do when a person is on turn, or between hands', () => {
  expect(botToAct(allLooked(started()))).toBeNull()
  expect(botToAct(playing())).toBeNull()
  expect(botToAct(annAndBots())).toBeNull()
  expect(botToAct(finishHand(started()).table)).toBeNull()
})

test('the bot on turn is next once everyone has looked', () => {
  const t = actAs(allLooked(started()), 'ann', { type: 'bid', tricks: 0 })
  expect(botToAct(t)).toBe(1)
  expect(botAction(t, 1).action).toMatchObject({ type: 'bid' })
})

test('a strategy that throws or cheats is replaced by a legal move', () => {
  const bidding = allLooked(run(annAndBots(), 'ann', { t: 'start' }))
  const onBot: TableState = { ...bidding, game: { ...bidding.game!, hand: { ...bidding.game!.hand!, turn: 1 } } }
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  const broken = () => { throw new Error('broken') }
  expect(botAction(onBot, 1, broken)).toEqual({ action: { type: 'bid', tricks: 1 }, fellBack: 'threw' })
  expect(errors).toHaveBeenCalledOnce()
  errors.mockRestore()
  expect(botAction(onBot, 1, () => ({ type: 'bid', tricks: 14 }))).toEqual({ action: { type: 'bid', tricks: 1 }, fellBack: 'illegal' })
  expect(botAction(onBot, 1, () => ({ type: 'blind' })).fellBack).toBe('illegal')

  let play = allBid(started())
  play = actAs(play, 'ann', { type: 'play', card: '2H' })
  expect(botAction(play, 1, () => ({ type: 'play', card: '2D' }))).toEqual({ action: { type: 'play', card: '2S' }, fellBack: 'illegal' })
})

/** Every position reached in some hands played by four bots, just before each action. */
function* positions(seed: number, settings = {}, hands = 1): Generator<TableState> {
  const r = random(seed)
  let t = runBots(botTable(SEATS.map(() => BOT_LEVELS[r(3)]!), settings), 'sim', { t: 'start' }, r)
  while (t.phase === 'playing' && t.game!.handNumber < hands) {
    const seat = botToAct(t)
    if (seat === null) {
      t = runBots(t, 'sim', { t: 'deal', handNumber: t.game!.handNumber }, r)
      continue
    }
    yield t
    t = runBots(t, occupants(t)[seat]!, { t: 'act', handId: t.handId!, action: botAction(t, seat).action }, r)
  }
}

/** The same position with the other three hands shuffled together and dealt out again. */
function rearranged(t: TableState, seat: number, seed: number): TableState {
  const r = random(seed)
  const copy = structuredClone(t)
  const { hands } = copy.game!.hand!
  const pool = hands.flatMap((cards, s) => (s === seat ? [] : cards))
  for (let i = pool.length - 1; i > 0; i--) {
    const j = r(i + 1)
    ;[pool[i], pool[j]] = [pool[j]!, pool[i]!]
  }
  copy.game!.hand!.hands = hands.map((cards, s) => (s === seat ? cards : sortHand(pool.splice(0, cards.length))))
  return copy
}

test('decisions do not depend on hidden cards', () => {
  let checked = 0
  for (let seed = 1; seed <= 40; seed++) {
    for (const t of positions(seed)) {
      const seat = botToAct(t)!
      for (const level of BOT_LEVELS) {
        t.seats[seat]!.bot!.level = level
        expect(botAction(rearranged(t, seat, seed), seat), `seed ${seed}, ${level}`).toEqual(botAction(t, seat))
        checked++
      }
    }
  }
  expect(checked).toBeGreaterThan(5000)
})

test('every action is legal under unusual settings', () => {
  const unusual = [
    { nilValue: 0, bagLimit: null, teamBidCap: false, failedNilCounts: true, blindNil: false },
    { nilValue: 500, bagLimit: 1, bagPenalty: 500, floor: -1000 },
    { target: 100, blindNilDeficit: 100 },
  ]
  for (const [i, settings] of unusual.entries()) {
    for (let seed = 1; seed <= 10; seed++) {
      for (const t of positions(seed, settings, 3)) expect(botAction(t, botToAct(t)!).fellBack, `settings ${i}, seed ${seed}`).toBeNull()
    }
  }
})

/** Bots everywhere, with the given seats blind nil and the rest bidding for themselves, ready to trade. */
function botsTrading(seed: number, blind: number[]): TableState {
  const r = random(seed)
  let t = runBots(botTable(SEATS.map(() => BOT_LEVELS[r(3)]!)), 'sim', { t: 'start' }, r)
  for (const s of blind) t = runBots(t, `bot-${s}`, { t: 'act', handId: t.handId!, action: { type: 'blind' } }, r)
  while (t.game!.hand!.phase === 'bidding') {
    const seat = botToAct(t)!
    t = runBots(t, `bot-${seat}`, { t: 'act', handId: t.handId!, action: botAction(t, seat).action }, r)
  }
  return t
}

test('every bot that must trade does, whoever leads, and then play begins', () => {
  for (let seed = 1; seed <= 10; seed++) {
    let t = botsTrading(seed, [0, 1])
    const order = []
    while (t.game!.hand!.phase === 'trading') {
      const seat = botToAct(t)!
      const { action, fellBack } = botAction(t, seat)
      expect([action.type, fellBack]).toEqual(['trade', null])
      order.push(seat)
      t = runBots(t, `bot-${seat}`, { t: 'act', handId: t.handId!, action }, random(1))
    }
    expect(order).toEqual([0, 1, 2, 3])
    expect(botToAct(t)).toBe(t.game!.hand!.turn)
  }
})

test('the bot due to lead waits while people trade', () => {
  let t = run(annAndBots(), 'ann', { t: 'start' })
  t = { ...t, game: { ...t.game!, hand: { ...t.game!.hand!, phase: 'trading', turn: 1, looked: [true, true, true, true],
    bids: [{ tricks: 0, blind: true }, { tricks: 3, blind: false }, { tricks: 3, blind: false }, { tricks: 3, blind: false }],
    picks: [null, null, '2D', null], received: [null, null, null, null] } } }
  expect(botToAct(t)).toBeNull()
})

test('hidden cards never change a trade', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const t = botsTrading(seed, [0])
    for (const seat of [0, 2] as const) expect(botAction(rearranged(t, seat, seed), seat)).toEqual(botAction(t, seat))
  }
})

test('a trading strategy that fails gives the lowest card', () => {
  const t = botsTrading(1, [0])
  const cards = t.game!.hand!.hands[2]!
  const { action, fellBack } = botAction(t, 2, () => ({ type: 'trade', card: t.game!.hand!.hands[1]![0]! }))
  expect(fellBack).toBe('illegal')
  if (action.type !== 'trade') throw new Error(`Expected a trade, got ${action.type}`)
  expect(cards).toContain(action.card)
  expect(rankOf(action.card)).toBe(Math.min(...cards.map(rankOf)))
})
