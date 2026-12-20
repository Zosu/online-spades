/**
 * @file What each person is sent about a table.
 *
 * This is what keeps cards secret. A `TableState` holds everyone's cards, so it must never be sent to a
 * browser. Only the result of `viewFor` may be, and it leaves out whatever the viewer may not see.
 */

import { legalCards, maxBid, SEATS, stillChoosing } from '../shared/hand.ts'
import type { HandView, PublicPlayer, TableView } from '../shared/protocol.ts'
import type { SeatState, TableState } from './table.ts'
import { claimBlock, missingSeats, seatOf, visibleSeats } from './table.ts'

/** Every bot looks like this. */
const BOT_FACE = { kind: 'character', id: 'robot' } as const

/** What everyone may know about whoever is in a seat. */
function playerIn({ occupant, bot }: SeatState, people: ReadonlyMap<string, PublicPlayer>): PublicPlayer | null {
  if (occupant === null) return null
  return bot ? { id: occupant, name: bot.name, face: BOT_FACE, bot: bot.level } : people.get(occupant) ?? null
}

/**
 * Builds what one person is sent. `present` lists everyone with the table open;
 * `people` must include them and every person seated. Bots need no entry.
 */
export function viewFor(
  table: TableState, viewerId: string, people: ReadonlyMap<string, PublicPlayer>,
  present: readonly string[], connected: ReadonlySet<string>,
): TableView {
  const { game } = table
  const hand = game?.hand ?? null
  /** Whose cards someone watches, or null. */
  const watchingOf = (id: string) => table.watching[id] ?? null
  return {
    code: table.code,
    phase: table.phase,
    settings: table.settings,
    you: {
      id: viewerId,
      seat: seatOf(table, viewerId),
      isHost: table.hostId === viewerId,
      watching: watchingOf(viewerId),
    },
    seats: SEATS.map(seat => {
      const { occupant, bot } = table.seats[seat]!
      return {
        player: playerIn(table.seats[seat]!, people),
        connected: occupant !== null && (Boolean(bot) || connected.has(occupant)),
        isHost: occupant !== null && occupant === table.hostId,
        bid: hand?.bids[seat] ?? null,
        tricks: hand?.tricksTaken[seat] ?? 0,
        cardCount: hand?.hands[seat]!.length ?? 0,
        claim: claimBlock(table, viewerId, seat),
      }
    }),
    spectators: present.flatMap(id => {
      const person = people.get(id)
      return person && seatOf(table, id) === null ? [{ ...person, watching: watchingOf(id) }] : []
    }),
    missing: missingSeats(table, connected),
    scores: game?.scores ?? [0, 0],
    bags: game?.bags ?? [0, 0],
    handNumber: game?.handNumber ?? 0,
    nextDealer: game?.nextDealer ?? null,
    hand: handView(table, viewerId),
    lastTrick: hand ? hand.lastTrick : game?.finalTrick ?? null,
    lastSummary: game?.history.at(-1) ?? null,
    winner: game?.winner ?? null,
    statsOff: table.statsOff ?? false,
  }
}

/** The hand in progress as one person may see it, or null between hands. */
function handView(table: TableState, viewerId: string): HandView | null {
  const hand = table.game?.hand
  if (!hand || hand.phase === 'done') return null
  const seat = seatOf(table, viewerId)
  const visible = visibleSeats(table, viewerId)
  const bidding = hand.phase === 'bidding'
  return {
    handId: table.handId!,
    dealer: hand.dealer,
    turn: hand.turn,
    phase: hand.phase,
    trick: hand.trick,
    spadesBroken: hand.spadesBroken,
    choosing: stillChoosing(hand),
    hands: SEATS.map(s => (visible.includes(s) ? hand.hands[s]! : null)),
    mustChoose: bidding && seat !== null && !hand.looked[seat] && !hand.blindCommitted[seat],
    blindCommitted: seat !== null && hand.blindCommitted[seat]!,
    legal: seat === null ? [] : legalCards(hand, seat),
    maxBid: bidding && seat === hand.turn && hand.looked[seat] ? maxBid(hand, seat, table.settings) : null,
    // Only useful while waiting. Afterwards it would name a card in their partner's hand.
    gave: seat !== null && hand.phase === 'trading' ? hand.picks![seat]! : null,
    received: seat === null ? null : hand.received?.[seat] ?? null,
  }
}
