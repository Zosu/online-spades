/**
 * @file Seating bots, replacing them, and statistics when they play.
 */

import { expect, test } from 'vitest'
import type { TableState } from '../../src/server/table.ts'
import { missingSeats, passHost, playerReturned } from '../../src/server/table.ts'
import { allBid, allLooked, annAndBots, dealNext, EVERYONE, finishHand, lobby4, occupants, playing, run, seat, withBot, without } from './driver.ts'

const noDan = without('dan')
/** Dan has dropped out mid-hand and a bot is playing his cards. */
const botForDan = (t: TableState = allBid(playing())) => withBot(t, 3, 'medium', noDan)
/** The bot's name in each seat, or null. */
const names = (t: TableState) => t.seats.map(s => s.bot?.name ?? null)

test('only the host adds a bot, and only where no connected person sits', () => {
  const t = run(lobby4(), 'dan', { t: 'stand' })
  expect(() => run(t, 'bob', { t: 'bot', seat: 3, level: 'easy' })).toThrow('not-host')
  expect(() => withBot(t, 1)).toThrow('not-disconnected')
  expect(withBot(t, 3, 'easy').seats[3]!.bot).toEqual({ name: 'Chip', level: 'easy' })
})

test('a lobby of one person and three bots can start', () => {
  const t = annAndBots()
  expect(names(t)).toEqual([null, 'Chip', 'Dot', 'Gizmo'])
  expect(new Set(occupants(t)).size).toBe(4)
  expect(run(t, 'ann', { t: 'start' })).toMatchObject({ phase: 'playing', hostId: 'ann' })
})

test('changing the level keeps the same bot', () => {
  const t = annAndBots()
  const after = withBot(t, 2, 'hard')
  expect(after.seats[2]).toEqual({ ...t.seats[2], bot: { name: 'Dot', level: 'hard' } })
})

test('a bot is removed in the lobby but not during a game', () => {
  const t = annAndBots()
  expect(run(t, 'ann', { t: 'openSeat', seat: 1 }).seats[1]).toMatchObject({ occupant: null, reservedFor: null })
  expect(missingSeats(run(t, 'ann', { t: 'openSeat', seat: 1 }), new Set(EVERYONE))).toEqual([{ seat: 1, why: 'open' }])
  expect(() => run(run(t, 'ann', { t: 'start' }), 'ann', { t: 'openSeat', seat: 1 })).toThrow('not-allowed')
})

test('anyone can take a bot seat in the lobby, including someone moving seats', () => {
  const t = annAndBots()
  const joined = run(t, 'eve', { t: 'sit', seat: 1 })
  expect(occupants(joined)[1]).toBe('eve')
  expect(names(joined)).toEqual([null, null, 'Dot', 'Gizmo'])
  const moved = run(joined, 'ann', { t: 'sit', seat: 2 })
  expect(occupants(moved).slice(0, 3)).toEqual([null, 'eve', 'ann'])
  expect(moved.hostId).toBe('ann')
})

test('a bot takes over a disconnected seat with its cards, bid and turn', () => {
  const before = allBid(playing())
  const after = botForDan(before)
  expect(after.seats[3]).toMatchObject({ reservedFor: 'dan', bot: { name: 'Chip', level: 'medium' } })
  expect(after.game).toEqual(before.game)
  expect(missingSeats(after, new Set(noDan.connected))).toEqual([])
})

test('a bot cannot replace a player who has just reconnected', () => {
  expect(() => withBot(playing(), 3)).toThrow('not-disconnected')
})

test('a bot in an opened seat still keeps it for the player who left', () => {
  const opened = run(playing(), 'ann', { t: 'openSeat', seat: 3 }, noDan)
  expect(withBot(opened, 3, 'easy', noDan).seats[3]!.reservedFor).toBe('dan')
})

test('the disconnected player gets the seat back mid-hand', () => {
  const back = playerReturned(botForDan(), 'dan')
  expect(occupants(back)[3]).toBe('dan')
  expect(back.seats[3]!.bot ?? null).toBeNull()
  expect(back.seats[3]!.reservedFor).toBeNull()
})

test('a spectator takes over a bot mid-hand unless they saw other cards', () => {
  const t = botForDan(allLooked(run(playing({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 1 })))
  expect(() => run(t, 'eve', { t: 'sit', seat: 3 }, noDan)).toThrow('seen-other-cards')
  const taken = run(t, 'fay', { t: 'sit', seat: 3 }, noDan)
  expect(occupants(taken)[3]).toBe('fay')
  expect(names(taken)).toEqual([null, null, null, null])
  expect(occupants(playerReturned(taken, 'dan'))[3]).toBe('fay')
})

test('hosting skips bots when the host stands or is away', () => {
  const t = withBot(run(lobby4(), 'bob', { t: 'stand' }), 1)
  expect(run(t, 'ann', { t: 'stand' }).hostId).toBe('cat')
  expect(passHost(t, new Set(['cat', 'dan', occupants(t)[1]!])).hostId).toBe('cat')
})

test('a returning owner whose seat a bot held is host again', () => {
  const away = without('ann')
  const passed = passHost(playing(), new Set(away.connected))
  expect(passed.hostId).toBe('bob')
  const t = run(passed, 'bob', { t: 'bot', seat: 0, level: 'medium' }, away)
  expect(playerReturned(t, 'ann')).toMatchObject({ hostId: 'ann', ownerId: 'ann' })
})

test('when the last person stands mid-hand, the hand is cancelled and the next to sit hosts', () => {
  const t = run(run(annAndBots(), 'ann', { t: 'start' }), 'ann', { t: 'stand' })
  expect(t).toMatchObject({ hostId: null, ownerId: null, handId: null, game: { hand: null, handNumber: 0 } })
  const next = run(t, 'eve', { t: 'sit', seat: 0 })
  expect(next.hostId).toBe('eve')
  expect(run(next, 'eve', { t: 'deal', handNumber: 0 }).game!.hand).not.toBeNull()
})

test('all people away still pauses a table with bots', () =>
  expect(missingSeats(run(annAndBots(), 'ann', { t: 'start' }), new Set())).toEqual([{ seat: 0, why: 'disconnected' }]))

test('a game with a bot reports nothing, even after a person replaces it', () => {
  const solo = finishHand(run(annAndBots(), 'ann', { t: 'start' }))
  expect(solo.table.game!.handNumber).toBe(1)
  expect(solo.events).toEqual([])
  const replaced = run(run(annAndBots(), 'ann', { t: 'start' }), 'eve', { t: 'sit', seat: 1 })
  expect(finishHand(replaced).events).toEqual([])
})

test('a hand scored before the bot joined was still reported', () => {
  const first = finishHand(playing())
  expect(first.events).toHaveLength(1)
  const second = finishHand(dealNext(withBot(first.table, 3, 'medium', noDan)))
  expect(second.events).toEqual([])
})

test('a rematch without bots counts again', () => {
  const over = finishHand(run(annAndBots({ target: 200 }), 'ann', { t: 'start' })).table
  expect(over.phase).toBe('gameOver')
  const people = (['bob', 'cat', 'dan'] as const).reduce((t, name, i) => run(t, name, { t: 'sit', seat: seat(i + 1) }), over)
  expect(finishHand(run(people, 'ann', { t: 'rematch' })).events).toHaveLength(2)
})

test('a bot added after the game is over counts from the rematch', () => {
  const over = finishHand(playing({ target: 200 })).table
  const t = run(withBot(over, 3, 'easy', noDan), 'ann', { t: 'rematch' }, noDan)
  expect(finishHand(t).events).toEqual([])
})

test('a table saved before bots existed still works', () => {
  const old = JSON.parse(JSON.stringify(allBid(playing()), (key, value) =>
    (['bot', 'statsOff', 'played'].includes(key) ? undefined : value))) as TableState
  expect(finishHand(old).events).toHaveLength(1)
  expect(finishHand(botForDan(old)).table.game!.handNumber).toBe(1)
})
