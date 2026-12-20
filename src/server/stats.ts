/**
 * @file Players' statistics: adding the results of hands and games, and reading them back.
 *
 * Hands and games that don't count, because a bot has played, never reach this file: `table.ts` sends no
 * events for them.
 */

import type { Stats } from '../shared/protocol.ts'
import { SEATS, teamOf } from '../shared/hand.ts'
import type { Db } from './db.ts'
import type { TableEvent } from './table.ts'

/** Columns that only ever count up. The names match the `Stats` type and the database. */
const COUNTERS = [
  'games', 'wins', 'contracts', 'contractsMade', 'nils', 'nilsMade', 'blindNils', 'blindNilsMade', 'hands', 'bags',
] as const
/** The name of one counter. */
type Counter = (typeof COUNTERS)[number]

/** Adds to a player's counters, starting their row if they have none. */
function add(db: Db, id: string, changes: Partial<Record<Counter, number>>): void {
  db.prepare('INSERT OR IGNORE INTO stats (profile_id) VALUES (?)').run(id)
  // Column names come only from the Counter type, never from user input.
  const columns = Object.keys(changes) as Counter[]
  db.prepare(`UPDATE stats SET ${columns.map(c => `${c} = ${c} + ?`).join(', ')} WHERE profile_id = ?`)
    .run(...columns.map(c => changes[c]!), id)
}

/** Adds results to people's statistics. Call inside the transaction that saves the table. */
export function recordEvents(db: Db, events: readonly TableEvent[]): void {
  for (const event of events) {
    for (const seat of SEATS) {
      const team = teamOf(seat)
      const occupant = event.occupants[seat]!
      if (event.t === 'gameFinished') {
        const score = event.scores[team]
        add(db, occupant, { games: 1, wins: event.winner === team ? 1 : 0 })
        db.prepare('UPDATE stats SET best = max(coalesce(best, ?1), ?1), worst = min(coalesce(worst, ?1), ?1) WHERE profile_id = ?2')
          .run(score, occupant)
        continue
      }
      const result = event.summary.teams[team]
      const bidder = event.bidders[seat]!
      const nil = result.nils.find(n => n.seat === seat)
      if (!nil) add(db, bidder, { contracts: 1, contractsMade: result.contractMade ? 1 : 0 })
      else if (nil.blind) add(db, bidder, { blindNils: 1, blindNilsMade: nil.made ? 1 : 0 })
      else add(db, bidder, { nils: 1, nilsMade: nil.made ? 1 : 0 })
      add(db, occupant, { hands: 1, bags: result.bags })
    }
  }
}

/** A player's statistics, all zero if they have not played. */
export function getStats(db: Db, id: string): Stats {
  const row = db.prepare(`SELECT ${COUNTERS.join(', ')}, best, worst FROM stats WHERE profile_id = ?`).get(id)
  const empty = Object.fromEntries(COUNTERS.map(c => [c, 0]))
  return { ...empty, best: null, worst: null, ...row } as Stats
}
