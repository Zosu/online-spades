/**
 * @file A whole game: hands played one after another until a team wins.
 *
 * It sits between `hand.ts`, which plays a single hand, and the server's `table.ts`, which knows about
 * people and seats. Every function returns a new state and leaves the old one unchanged.
 */

import type { Card } from './cards.ts'
import type { Bid, FinishedTrick, GameAction, HandState, Seat, Team } from './hand.ts'
import { applyToHand, nextSeat, RuleError, SEATS, startHand, teamOf } from './hand.ts'
import type { TeamResult } from './scoring.ts'
import { scoreHand, winnerOf } from './scoring.ts'
import type { Settings } from './settings.ts'

/** The result of one finished hand, kept for the score table and statistics. */
export interface HandSummary {
  handNumber: number
  bids: Bid[]
  tricksTaken: number[]
  teams: [TeamResult, TeamResult]
  scoresAfter: [number, number]
}

/** Everything about a game in progress. Pairs are indexed by team, and lists of four by seat. */
export interface GameState {
  settings: Settings
  scores: [number, number]
  bags: [number, number]
  /** Hands finished so far. */
  handNumber: number
  nextDealer: Seat
  hand: HandState | null
  /** The last trick of the hand just scored, until the next deal. */
  finalTrick: FinishedTrick | null
  history: HandSummary[]
  winner: Team | null
}

/** A game with no hands played yet. */
export const newGame = (settings: Settings, firstDealer: Seat): GameState => ({
  settings, scores: [0, 0], bags: [0, 0], handNumber: 0, nextDealer: firstDealer, hand: null, finalTrick: null, history: [], winner: null,
})

/**
 * Starts the next hand with the cards given.
 *
 * @param hands The four players' cards, by seat.
 * @throws {RuleError} 'wrong-phase' if a hand is in progress or the game is over.
 */
export function dealHand(game: GameState, hands: Card[][]): GameState {
  if (game.hand || game.winner !== null) throw new RuleError('wrong-phase')
  return { ...game, finalTrick: null, hand: startHand(hands, game.nextDealer, SEATS.map(seat => canGoBlind(game, seat))) }
}

/** Whether the settings and the current score let this seat go blind nil. */
function canGoBlind({ settings, scores }: GameState, seat: Seat): boolean {
  if (!settings.blindNil) return false
  if (settings.blindNilDeficit === null) return true
  const team = teamOf(seat)
  return scores[team === 0 ? 1 : 0] - scores[team] >= settings.blindNilDeficit
}

/**
 * Applies one player's action. When it ends the hand, the hand is scored as well.
 *
 * @throws {RuleError} If no hand is in progress, or the action breaks a rule.
 */
export function applyToGame(game: GameState, seat: Seat, action: GameAction): GameState {
  if (!game.hand) throw new RuleError('wrong-phase')
  const hand = applyToHand(game.hand, seat, action, game.settings)
  return hand.phase === 'done' ? finishHand(game, hand) : { ...game, hand }
}

/** Scores a finished hand, adds it to the history, and works out whether anyone has won. */
function finishHand(game: GameState, hand: HandState): GameState {
  const bids = hand.bids as Bid[]
  const teams = scoreHand(bids, hand.tricksTaken, game.bags, game.settings)
  const scores: [number, number] = [game.scores[0] + teams[0].points, game.scores[1] + teams[1].points]
  const handNumber = game.handNumber + 1
  return {
    ...game,
    scores,
    bags: [teams[0].bagsCarried, teams[1].bagsCarried],
    handNumber,
    nextDealer: nextSeat(hand.dealer),
    hand: null,
    finalTrick: hand.lastTrick,
    history: [...game.history, { handNumber, bids, tricksTaken: hand.tricksTaken, teams, scoresAfter: scores }],
    winner: winnerOf(scores, game.settings),
  }
}

/** Abandons the current hand. The same dealer deals again. */
export function cancelHand(game: GameState): GameState {
  if (!game.hand) throw new RuleError('wrong-phase')
  return { ...game, hand: null }
}
