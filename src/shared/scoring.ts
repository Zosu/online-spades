/**
 * @file Scoring a hand and deciding who has won.
 *
 * The worked examples in the requirements (docs/superpowers/specs) are covered by
 * `test/shared/scoring.test.ts`.
 */

import type { Bid, Seat, Team } from './hand.ts'
import type { Settings } from './settings.ts'

/** How one nil or blind nil turned out. `points` is negative if it failed. */
export interface NilResult { seat: Seat; blind: boolean; made: boolean; points: number }

/** One team's result for a hand, broken down so that the summary can explain it. */
export interface TeamResult {
  /** Sum of the team's non-nil bids. */
  contract: number
  countedTricks: number
  /** Null when both partners bid nil, so there is nothing to make. */
  contractMade: boolean | null
  contractPoints: number
  nils: NilResult[]
  bags: number
  /** Points lost to bags this hand, as a positive number. */
  penalty: number
  /** Total change in score, with everything included. */
  points: number
  bagsCarried: number
}

/**
 * Scores a hand for both teams.
 *
 * @param bids Bids by seat.
 * @param tricksTaken Tricks by seat.
 * @param priorBags Bags each team carried into this hand.
 */
export function scoreHand(
  bids: Bid[], tricksTaken: number[], priorBags: [number, number], settings: Settings,
): [TeamResult, TeamResult] {
  return [
    scoreTeam([0, 2], bids, tricksTaken, priorBags[0], settings),
    scoreTeam([1, 3], bids, tricksTaken, priorBags[1], settings),
  ]
}

/** Adds up a list of numbers. */
const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0)

/**
 * Scores one team. A nil is judged by its bidder's own tricks, and the contract by the tricks of those
 * who did bid. `failedNilCounts` decides whether a failed nil's tricks help the contract or are bags.
 * One hand can bring more than one bag penalty.
 */
function scoreTeam(seats: Seat[], bids: Bid[], taken: number[], priorBags: number, s: Settings): TeamResult {
  /** Whether this seat bid nil, blind or not. */
  const isNil = (seat: Seat) => bids[seat]!.tricks === 0
  const bidders = seats.filter(seat => !isNil(seat))
  const contract = sum(bidders.map(seat => bids[seat]!.tricks))
  const ownTricks = sum(bidders.map(seat => taken[seat]!))
  const nilTricks = sum(seats.filter(isNil).map(seat => taken[seat]!))

  const nils = seats.filter(isNil).map((seat): NilResult => {
    const { blind } = bids[seat]!
    const made = taken[seat] === 0
    const value = blind ? s.blindNilValue : s.nilValue
    return { seat, blind, made, points: made ? value : -value }
  })

  const countedTricks = ownTricks + (s.failedNilCounts ? nilTricks : 0)
  const made = countedTricks >= contract
  const bags = (made ? countedTricks - contract : 0) + (s.failedNilCounts ? 0 : nilTricks)
  const penalties = s.bagLimit === null ? 0 : Math.floor((priorBags + bags) / s.bagLimit)
  const contractPoints = contract === 0 ? 0 : 10 * (made ? contract : -contract)
  const penalty = penalties * s.bagPenalty

  return {
    contract,
    countedTricks,
    contractMade: contract === 0 ? null : made,
    contractPoints,
    nils,
    bags,
    penalty,
    points: contractPoints + sum(nils.map(n => n.points)) + bags - penalty,
    bagsCarried: priorBags + bags - penalties * (s.bagLimit ?? 0),
  }
}

/**
 * The winning team, or null if play goes on. When both teams qualify the higher score wins, and a tie
 * means another hand.
 */
export function winnerOf([a, b]: [number, number], { target, floor }: Settings): Team | null {
  const over = Math.max(a, b) >= target || (floor !== null && Math.min(a, b) <= floor)
  if (!over || a === b) return null
  return a > b ? 0 : 1
}
