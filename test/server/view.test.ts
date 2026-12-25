/**
 * @file What each person is sent, and above all that it never holds cards they may not see.
 */

import { PRESETS } from '../../src/shared/face.ts'
import { expect, test } from 'vitest'
import type { WatchTarget } from '../../src/shared/protocol.ts'
import type { TableState } from '../../src/server/table.ts'
import { viewFor } from '../../src/server/view.ts'
import { actAs, allBid, allLooked, annAndBots, dealNext, EVERYONE, finishHand, PLAYERS, playing, run, trading, without } from './driver.ts'
import { playthrough } from './playthrough.ts'

const people = new Map(EVERYONE.map((id, i) => [id, { id, name: id.toUpperCase(), face: PRESETS[i]! }]))
/** What this person is sent. */
const view = (t: TableState, viewer: string, connected = EVERYONE) =>
  viewFor(t, viewer, people, connected, new Set(connected))

/** Hidden cards that appear anywhere in what a viewer is sent. Deliberately does not use the server's own rules. */
function leaks(t: TableState, viewer: string, eveWatches: WatchTarget): string[] {
  const hand = t.game?.hand
  if (!hand) return []
  const sent = JSON.stringify(view(t, viewer))
  return hand.hands.flatMap((cards, seat) => {
    const mayWatch = viewer === PLAYERS[seat] || (viewer === 'eve' && (eveWatches === 'all' || eveWatches === seat))
    // While trading, a player is shown the card they gave their partner.
    const gave = hand.phase === 'trading' ? hand.picks![PLAYERS.indexOf(viewer)] : null
    return mayWatch && hand.looked[seat] ? [] : cards.filter(c => c !== gave && sent.includes(`"${c}"`))
  })
}

test.each<[WatchTarget]>([[1], ['all']])('nobody is ever sent a hidden card (Eve watches %s)', eveWatches => {
  let checked = 0
  let trading = 0
  for (let seed = 1; seed <= 20; seed++) {
    for (const t of playthrough(seed, eveWatches)) {
      for (const viewer of EVERYONE) expect(leaks(t, viewer, eveWatches), `seed ${seed}, ${viewer}`).toEqual([])
      checked++
      if (t.game?.hand?.phase === 'trading') trading++
    }
  }
  expect(checked).toBeGreaterThan(2000)
  expect(trading).toBeGreaterThan(20)
}, 15_000)

test('a bot is sent only its own cards, and finished tricks are never sent', () => {
  let t = allBid(run(annAndBots(), 'ann', { t: 'start' }))
  const bot = t.seats[1]!.occupant!
  for (let i = 0; i < 6; i++) {
    const { hand } = t.game!
    t = actAs(t, t.seats[hand!.turn]!.occupant!, { type: 'play', card: hand!.hands[hand!.turn]![0]! })
  }
  expect(t.game!.hand!.played).toHaveLength(1)
  expect(view(t, bot).hand!.hands.map(h => h !== null)).toEqual([false, true, false, false])
  for (const viewer of ['ann', 'eve', bot]) expect(JSON.stringify(view(t, viewer))).not.toContain('"played"')
})

test('bots are shown from their seat, always connected, and statistics are off', () => {
  const v = view(run(annAndBots(), 'ann', { t: 'start' }), 'ann', ['ann'])
  expect(v.seats[1]).toMatchObject({
    player: { name: 'Chip', bot: 'medium', face: { kind: 'character', id: 'robot' } }, connected: true, isHost: false,
  })
  expect([v.missing, v.spectators, v.statsOff]).toEqual([[], [], true])
  expect(view(playing(), 'ann').statsOff).toBe(false)
})

test('a chosen blind nil is known only to its owner until it is announced', () => {
  const before = playing()
  const after = actAs(before, 'cat', { type: 'blind' })
  expect(view(after, 'cat').hand).toMatchObject({ blindCommitted: true, mustChoose: false })
  for (const other of ['ann', 'bob', 'dan', 'eve']) expect(view(after, other)).toEqual(view(before, other))
})

test('looking is not revealed to others', () => {
  const before = playing()
  const after = actAs(before, 'cat', { type: 'look' })
  expect(view(after, 'cat').hand!.hands[2]).toHaveLength(13)
  expect(view(after, 'ann')).toEqual(view(before, 'ann'))
})

test('a player is told only their own choices', () => {
  expect(view(playing(), 'bob').hand).toMatchObject({ mustChoose: true, maxBid: null, legal: [] })
  expect(view(allLooked(playing()), 'ann').hand).toMatchObject({ mustChoose: false, maxBid: 13 })
  expect(view(allLooked(playing()), 'bob').hand!.maxBid).toBeNull()
  const play = allBid(playing())
  expect(view(play, 'ann').hand!.legal).toHaveLength(13)
  expect(view(play, 'bob').hand!.legal).toEqual([])
  expect(view(play, 'eve').hand).toMatchObject({ mustChoose: false, maxBid: null, legal: [] })
})

test('seats show bids, tricks and card counts without the cards', () => {
  const t = allBid(playing())
  const played = actAs(t, 'ann', { type: 'play', card: '2H' })
  const v = view(played, 'bob')
  expect(v.seats.map(s => [s.player?.name, s.bid?.tricks, s.tricks, s.cardCount])).toEqual([
    ['ANN', 0, 0, 12], ['BOB', 13, 0, 13], ['CAT', 0, 0, 13], ['DAN', 0, 0, 13],
  ])
  expect(v.hand!.hands.map(h => h?.length ?? null)).toEqual([null, 13, null, null])
})

test('shows who is missing, who hosts and who is watching whom', () => {
  const t = run(playing({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 1 })
  const v = view(t, 'ann', without('dan').connected)
  expect(v.missing).toEqual([{ seat: 3, why: 'disconnected' }])
  expect(v.seats.map(s => [s.connected, s.isHost])).toEqual([[true, true], [true, false], [true, false], [false, false]])
  expect(v.spectators.map(s => [s.id, s.watching])).toEqual([['eve', 1], ['fay', null]])
  expect(v.you).toEqual({ id: 'ann', seat: 0, isHost: true, watching: null })
})

test('says why an open seat cannot be taken', () => {
  let t = allLooked(run(playing({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 1 }))
  t = run(t, 'dan', { t: 'stand' })
  expect(view(t, 'eve').seats[3]!.claim).toBe('seen-other-cards')
  expect(view(t, 'fay').seats[3]!.claim).toBeNull()
  expect(view(t, 'fay').seats[0]!.claim).toBe('taken')
})

test('the last trick and summary stay visible after the hand is scored', () => {
  const t = finishHand(playing()).table
  expect(view(t, 'ann')).toMatchObject({ hand: null, lastTrick: { winner: 1 }, lastSummary: { handNumber: 1 }, nextDealer: 0 })
  expect(view(dealNext(t), 'ann').lastTrick).toBeNull()
})

test('a confirmed trade card is known only to its owner until the swap', () => {
  const before = run(trading({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 0 })
  const after = actAs(before, 'ann', { type: 'trade', card: 'AH' })
  expect(view(before, 'bob').hand).toMatchObject({ phase: 'trading', choosing: [0, 2], gave: null, received: null })
  expect(view(after, 'ann').hand).toMatchObject({ choosing: [2], gave: 'AH', received: null })
  for (const other of ['bob', 'cat', 'dan', 'eve', 'fay']) {
    const was = view(before, other)
    expect(view(after, other), other).toEqual({ ...was, hand: { ...was.hand, choosing: [2] } })
  }
})

test('after the swap only the two partners know what moved', () => {
  let t = actAs(run(trading({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 0 }), 'ann', { type: 'trade', card: 'AH' })
  t = actAs(t, 'cat', { type: 'trade', card: '2D' })
  expect(view(t, 'ann').hand).toMatchObject({ phase: 'playing', choosing: [], gave: null, received: '2D' })
  expect(view(t, 'cat').hand).toMatchObject({ gave: null, received: 'AH' })
  for (const other of ['bob', 'dan', 'eve', 'fay']) expect(view(t, other).hand).toMatchObject({ gave: null, received: null })
})
