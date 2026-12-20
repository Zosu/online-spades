/**
 * @file Random but repeatable hands, for tests that check something at every step.
 */

import { dealCards } from '../../src/shared/cards.ts'
import { legalCards, maxBid, stillChoosing } from '../../src/shared/hand.ts'
import type { GameAction } from '../../src/shared/hand.ts'
import type { TableCommand, WatchTarget } from '../../src/shared/protocol.ts'
import type { TableState } from '../../src/server/table.ts'
import { lobby4, occupants, run } from './driver.ts'

/** A repeatable random source, so a failing game can be replayed. */
export function seeded(seed: number) {
  let a = seed
  return (max: number) => {
    a = (a + 0x6d2b79f5) | 0
    let x = Math.imul(a ^ (a >>> 15), 1 | a)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return Math.floor((((x ^ (x >>> 14)) >>> 0) / 4294967296) * max)
  }
}

/** Yields the table after every command of a few random hands, with Eve watching. */
export function* playthrough(seed: number, eveWatches: WatchTarget, hands = 2): Generator<TableState> {
  const random = seeded(seed)
  const over = { deal: () => dealCards(random), randomInt: random }
  let t = run(lobby4({ spectatorView: eveWatches === 'all' ? 'all' : 'one' }), 'eve', { t: 'watch', target: eveWatches })
  /** Runs one command and keeps the new table. */
  const step = (who: string, cmd: TableCommand) => (t = run(t, who, cmd, over))

  yield step('ann', { t: 'start' })
  while (t.phase === 'playing' && t.game!.handNumber < hands) {
    const { hand, nextDealer, handNumber } = t.game!
    if (!hand) {
      yield step(occupants(t)[nextDealer]!, { t: 'deal', handNumber })
      continue
    }
    const undecided = hand.looked.flatMap((looked, s) => (looked || hand.blindCommitted[s] ? [] : [s]))
    const someone = undecided[random(undecided.length || 1)]
    const act = (seat: number, action: GameAction) =>
      step(occupants(t)[seat]!, { t: 'act', handId: t.handId!, action })
    if (someone !== undefined) yield act(someone, { type: random(4) === 0 ? 'blind' : 'look' })
    else if (hand.phase === 'bidding') yield act(hand.turn, { type: 'bid', tricks: random(Math.min(5, maxBid(hand, hand.turn, t.settings) + 1)) })
    else if (hand.phase === 'trading') {
      const choosing = stillChoosing(hand)
      const seat = choosing[random(choosing.length)]!
      yield act(seat, { type: 'trade', card: hand.hands[seat]![random(13)]! })
    } else {
      const legal = legalCards(hand, hand.turn)
      yield act(hand.turn, { type: 'play', card: legal[random(legal.length)]! })
    }
  }
}
