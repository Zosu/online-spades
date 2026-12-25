/**
 * @file The rules of a table: seats, hosting, watching, pausing and taking over.
 */

import { expect, test } from 'vitest'
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts'
import { claimBlock, missingSeats, newTable, passHost, playerReturned, visibleSeats } from '../../src/server/table.ts'
import { viewFor } from '../../src/server/view.ts'
import { actAs, allLooked, dealNext, EVERYONE, finishHand, lobby4, occupants, PLAYERS, playing, run, runFull, trading, withBot, without } from './driver.ts'

const all = new Set(EVERYONE)

// Lobby and host

test('the first to sit hosts and keeps it when moving seats', () => {
  let t = run(newTable('ABCDE', 0), 'ann', { t: 'sit', seat: 2 })
  t = run(run(t, 'bob', { t: 'sit', seat: 0 }), 'ann', { t: 'sit', seat: 1 })
  expect([t.hostId, occupants(t)]).toEqual(['ann', ['bob', 'ann', null, null]])
})

test('an occupied seat cannot be taken', () =>
  expect(() => run(lobby4(), 'eve', { t: 'sit', seat: 1 })).toThrow('taken'))

test('sitting where you already sit is stale', () =>
  expect(() => run(lobby4(), 'ann', { t: 'sit', seat: 0 })).toThrow('stale'))

test('a standing host passes hosting clockwise', () => {
  const t = run(lobby4(), 'ann', { t: 'stand' })
  expect([t.hostId, t.ownerId]).toEqual(['bob', 'bob'])
  expect(run(lobby4(), 'ann', { t: 'stand' }, without('bob')).hostId).toBe('cat')
})

test('the next to sit hosts when nobody is seated', () => {
  const empty = run(run(newTable('ABCDE', 0), 'ann', { t: 'sit', seat: 0 }), 'ann', { t: 'stand' })
  expect([empty.hostId, run(empty, 'bob', { t: 'sit', seat: 3 }).hostId]).toEqual([null, 'bob'])
})

test('only the host starts, and only with four connected players', () => {
  expect(() => run(lobby4(), 'bob', { t: 'start' })).toThrow('not-host')
  expect(() => run(lobby4(), 'ann', { t: 'start' }, without('dan'))).toThrow('not-ready')
  expect(() => run(run(lobby4(), 'dan', { t: 'stand' }), 'ann', { t: 'start' })).toThrow('not-ready')
})

test('starting deals the first hand with a random dealer', () => {
  const t = run(lobby4(), 'ann', { t: 'start' }, { randomInt: n => n - 2 })
  expect([t.phase, t.game!.hand!.dealer]).toEqual(['playing', 2])
  expect(() => run(t, 'ann', { t: 'start' })).toThrow('stale')
})

test('only the host changes settings, and only in the lobby', () => {
  const settings = { ...DEFAULT_SETTINGS, target: 300 }
  expect(run(lobby4(), 'ann', { t: 'settings', settings }).settings.target).toBe(300)
  expect(() => run(lobby4(), 'bob', { t: 'settings', settings })).toThrow('not-host')
  expect(() => run(playing(), 'ann', { t: 'settings', settings })).toThrow('locked')
  const ended = run(playing(), 'ann', { t: 'endGame' })
  expect(run(ended, 'ann', { t: 'settings', settings }).settings.target).toBe(300)
})

// Pausing, returning and hosting while away

test('a missing player pauses play', () => {
  const t = playing()
  expect(() => run(t, 'ann', { t: 'act', handId: t.handId!, action: { type: 'look' } }, without('dan'))).toThrow('paused')
  expect(missingSeats(t, new Set(PLAYERS.slice(0, 3)))).toEqual([{ seat: 3, why: 'disconnected' }])
  expect(missingSeats(t, all)).toEqual([])
})

test('the host can open only a disconnected seat', () => {
  expect(() => run(playing(), 'ann', { t: 'openSeat', seat: 3 })).toThrow('not-disconnected')
  expect(() => run(playing(), 'bob', { t: 'openSeat', seat: 3 }, without('dan'))).toThrow('not-host')
  const t = run(playing(), 'ann', { t: 'openSeat', seat: 3 }, without('dan'))
  expect(missingSeats(t, all)).toEqual([{ seat: 3, why: 'open' }])
})

test('a returning player gets an unclaimed opened seat back', () => {
  const t = run(playing(), 'ann', { t: 'openSeat', seat: 3 }, without('dan'))
  expect(occupants(playerReturned(t, 'dan'))[3]).toBe('dan')
})

test('a returning player watches if the seat was claimed', () => {
  let t = run(playing(), 'ann', { t: 'openSeat', seat: 3 }, without('dan'))
  t = run(t, 'eve', { t: 'sit', seat: 3 })
  expect(occupants(playerReturned(t, 'dan'))).toEqual(['ann', 'bob', 'cat', 'eve'])
})

test('hosting passes clockwise to a connected player and returns to the owner', () => {
  const t = passHost(playing(), new Set(['cat', 'dan']))
  expect(t.hostId).toBe('cat')
  expect(passHost(t, new Set(['dan'])).hostId).toBe('dan')
  expect(playerReturned(t, 'ann').hostId).toBe('ann')
  expect(playerReturned(t, 'bob').hostId).toBe('cat')
})

test('hosting does not move if the host is here or no seated player is', () => {
  expect(passHost(playing(), all).hostId).toBe('ann')
  expect(passHost(playing(), new Set(['eve'])).hostId).toBe('ann')
})

test('an owner whose seat is claimed does not regain hosting', () => {
  let t = passHost(playing(), new Set(['bob', 'cat', 'dan', 'eve']))
  t = run(t, 'bob', { t: 'openSeat', seat: 0 }, without('ann'))
  t = run(t, 'eve', { t: 'sit', seat: 0 }, without('ann'))
  expect([t.ownerId, playerReturned(t, 'ann').hostId]).toEqual(['bob', 'bob'])
})

// Changing players

test('a claimer inherits the cards, bid, tricks and turn', () => {
  let t = actAs(allLooked(playing()), 'ann', { type: 'bid', tricks: 4 })
  const before = t.game
  t = run(run(t, 'ann', { t: 'stand' }), 'eve', { t: 'sit', seat: 0 })
  expect([occupants(t)[0], t.game]).toEqual(['eve', before])
})

test('play waits while a seat is open', () => {
  const t = run(playing(), 'dan', { t: 'stand' })
  expect(() => actAs(t, 'ann', { type: 'look' })).toThrow('paused')
})

test('only a spectator who has seen no other hand can step in', () => {
  let t = run(run(playing({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 1 }), 'fay', { t: 'watch', target: 3 })
  t = run(allLooked(t), 'dan', { t: 'stand' })
  expect(['eve', 'fay', 'new', 'ann'].map(p => claimBlock(t, p, 3))).toEqual(['seen-other-cards', null, null, 'already-seated'])
  expect(claimBlock(t, 'new', 0)).toBe('taken')
  expect(() => run(t, 'eve', { t: 'sit', seat: 3 })).toThrow('seen-other-cards')
})

test('someone who gave up a seat can reclaim only that one this hand', () => {
  let t = run(allLooked(playing({ spectatorView: 'one' })), 'dan', { t: 'stand' })
  t = run(t, 'cat', { t: 'stand' })
  expect([claimBlock(t, 'dan', 3), claimBlock(t, 'dan', 2)]).toEqual([null, 'seen-other-cards'])
  expect(visibleSeats(t, 'dan')).toEqual([3])
})

test('between hands anyone can step in', () => {
  const t = finishHand(run(playing({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 1 })).table
  expect(claimBlock(run(t, 'dan', { t: 'stand' }), 'eve', 3)).toBeNull()
})

test('cancelling a hand frees everyone to step in and records nothing', () => {
  const t = run(allLooked(run(playing({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 1 })), 'dan', { t: 'stand' })
  const r = runFull(t, 'ann', { t: 'cancelHand', handId: t.handId! })
  expect([claimBlock(r.table, 'eve', 3), r.events, r.table.game!.hand]).toEqual([null, [], null])
  expect(() => run(r.table, 'ann', { t: 'cancelHand', handId: t.handId! })).toThrow('stale')
  const redealt = dealNext(run(r.table, 'eve', { t: 'sit', seat: 3 }))
  expect([redealt.game!.hand!.dealer, redealt.handId === t.handId]).toEqual([3, false])
})

test('cancelling needs the host and a paused game', () => {
  const t = playing()
  expect(() => run(t, 'ann', { t: 'cancelHand', handId: t.handId! })).toThrow('not-paused')
  expect(() => run(t, 'bob', { t: 'cancelHand', handId: t.handId! }, without('dan'))).toThrow('not-host')
})

test('if every player gives up mid-hand, the hand is cancelled so that anyone can carry on', () => {
  let t = allLooked(run(playing({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 1 }))
  for (const p of PLAYERS) t = run(t, p, { t: 'stand' })
  expect([t.phase, t.game!.hand, t.handId, t.hostId, claimBlock(t, 'eve', 0)]).toEqual(['playing', null, null, null, null])
  expect(run(t, 'eve', { t: 'sit', seat: 0 }).hostId).toBe('eve')
})

// Dealing and stale commands

test('only the dealer or host deals later hands, once', () => {
  const t = finishHand(playing()).table
  expect(t.game!.nextDealer).toBe(0)
  const next = finishHand(dealNext(t)).table
  expect(() => run(next, 'cat', { t: 'deal', handNumber: 2 })).toThrow('not-dealer')
  expect(run(next, 'ann', { t: 'deal', handNumber: 2 }).game!.hand).not.toBeNull()
  const dealt = run(next, 'bob', { t: 'deal', handNumber: 2 })
  expect(() => run(dealt, 'bob', { t: 'deal', handNumber: 2 })).toThrow('stale')
  expect(() => run(next, 'bob', { t: 'deal', handNumber: 1 })).toThrow('stale')
})

test('an action for an earlier hand is stale', () =>
  expect(() => run(playing(), 'ann', { t: 'act', handId: 'old', action: { type: 'look' } })).toThrow('stale'))

test('spectators cannot act', () =>
  expect(() => actAs(playing(), 'eve', { type: 'look' })).toThrow('not-seated'))

// Watching

test('cards nobody has looked at are visible to nobody', () => {
  const t = run(playing({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 1 })
  expect(['ann', 'bob', 'eve'].map(p => visibleSeats(t, p))).toEqual([[], [], []])
})

test('players see their own cards; watchers see the one hand they chose', () => {
  const t = allLooked(run(playing({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 1 }))
  expect(['ann', 'dan', 'eve', 'fay'].map(p => visibleSeats(t, p))).toEqual([[0], [3], [1], []])
})

test('a watched seat locks for the hand and can change between hands', () => {
  const t = run(playing({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 1 })
  expect(() => run(t, 'eve', { t: 'watch', target: 2 })).toThrow('locked')
  expect(() => run(t, 'eve', { t: 'watch', target: null })).toThrow('locked')
  expect(run(finishHand(t).table, 'eve', { t: 'watch', target: 2 }).watching.eve).toBe(2)
})

test('one-hand mode refuses all hands, and players cannot watch', () => {
  expect(() => run(playing({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 'all' })).toThrow('not-allowed')
  expect(() => run(playing({ spectatorView: 'one' }), 'ann', { t: 'watch', target: 1 })).toThrow('not-allowed')
})

test('all-hands mode shows looked-at hands only after asking', () => {
  const t = actAs(playing({ spectatorView: 'all' }), 'bob', { type: 'look' })
  expect([visibleSeats(t, 'eve'), claimBlock(run(t, 'dan', { t: 'stand' }), 'eve', 3)]).toEqual([[], null])
  const watching = run(t, 'eve', { t: 'watch', target: 'all' })
  expect(visibleSeats(watching, 'eve')).toEqual([1])
  expect(claimBlock(run(watching, 'dan', { t: 'stand' }), 'eve', 3)).toBe('seen-other-cards')
  expect(() => run(t, 'eve', { t: 'watch', target: 1 })).toThrow('not-allowed')
})

test('taking a seat stops watching', () => {
  const t = run(run(playing({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 3 }), 'dan', { t: 'stand' })
  expect(run(t, 'eve', { t: 'sit', seat: 3 }).watching).toEqual({})
})

// Results

test('a scored hand reports who sat where and who made each bid', () => {
  let t = actAs(playing(), 'dan', { type: 'blind' })
  t = run(run(t, 'dan', { t: 'stand' }), 'eve', { t: 'sit', seat: 3 })
  const { events } = finishHand(t)
  expect(events).toMatchObject([{
    t: 'handScored', occupants: ['ann', 'bob', 'cat', 'eve'], bidders: ['ann', 'bob', 'cat', 'dan'],
    summary: { handNumber: 1 },
  }])
})

test('a finished game reports its result, and a rematch keeps seats and settings', () => {
  const { table, events } = finishHand(playing({ target: 200 }))
  expect(table.phase).toBe('gameOver')
  expect(events[1]).toEqual({ t: 'gameFinished', winner: 1, scores: [200, 230], occupants: PLAYERS })
  expect(() => run(table, 'bob', { t: 'rematch' })).toThrow('not-host')
  const again = run(table, 'ann', { t: 'rematch' })
  expect(again).toMatchObject({ phase: 'playing', settings: { target: 200 }, game: { scores: [0, 0], handNumber: 0 } })
  expect(occupants(again)).toEqual(PLAYERS)
  expect(() => run(again, 'ann', { t: 'rematch' })).toThrow('stale')
  expect(run(table, 'ann', { t: 'toLobby' })).toMatchObject({ phase: 'lobby', game: null })
})

test('ending early returns to the lobby with no result', () => {
  const r = runFull(playing(), 'ann', { t: 'endGame' })
  expect([r.table.phase, r.table.game, r.table.handId, r.events]).toEqual(['lobby', null, null, []])
  expect(() => run(playing(), 'bob', { t: 'endGame' })).toThrow('not-host')
})

// Trading

test('whoever takes over a seat keeps its confirmed card, person or bot', () => {
  const chosen = actAs(trading(), 'cat', { type: 'trade', card: '2D' })
  const byEve = run(run(chosen, 'cat', { t: 'stand' }), 'eve', { t: 'sit', seat: 2 })
  const byBot = withBot(chosen, 2, 'easy', without('cat'))
  for (const t of [byEve, byBot]) {
    const done = run(t, 'ann', { t: 'act', handId: t.handId!, action: { type: 'trade', card: 'AH' } }, without('cat'))
    expect(done.game!.hand).toMatchObject({ phase: 'playing', received: ['2D', null, 'AH', null] })
  }
  expect(() => actAs(byEve, 'eve', { type: 'trade', card: 'KD' })).toThrow('wrong-phase')
})

test('someone taking over a seat during a trade is not shown the partner’s choice', () => {
  const chosen = actAs(trading(), 'ann', { type: 'trade', card: 'AH' })
  const t = run(run(chosen, 'cat', { t: 'stand' }), 'eve', { t: 'sit', seat: 2 })
  const sent = viewFor(t, 'eve', new Map(), [], new Set())
  expect(sent.hand).toMatchObject({ choosing: [2], gave: null, received: null })
  expect(JSON.stringify(sent)).not.toContain('"AH"')
})

test('a hand can be cancelled during a trade', () => {
  const t = trading()
  expect(run(t, 'ann', { t: 'cancelHand', handId: t.handId! }, without('dan')).game!.hand).toBeNull()
})
