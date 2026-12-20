/**
 * @file The rules of a single hand: looking, bidding, trading cards and playing tricks.
 *
 * A hand moves through these phases:
 *   bidding -> trading (only after a blind nil, if the table allows it) -> playing -> done
 *
 * `applyToHand` is the only way to change a hand. It returns a new state or throws a RuleError, and
 * never changes the one it was given. The server runs these rules on every action, so a browser can't
 * cheat. Tricks and scores for a whole game are in `game.ts` and `scoring.ts`.
 */

import type { Card } from './cards.ts'
import { rankOf, sortHand, suitOf } from './cards.ts'
import type { Settings } from './settings.ts'

/** Seats run clockwise; 0 and 2 are partners, as are 1 and 3. */
export type Seat = 0 | 1 | 2 | 3
/** Team 0 has seats 0 and 2, and team 1 has seats 1 and 3. */
export type Team = 0 | 1

/** Every seat, in clockwise order. */
export const SEATS: readonly Seat[] = [0, 1, 2, 3]
/** The team a seat belongs to. */
export const teamOf = (seat: Seat): Team => (seat % 2) as Team
/** The next seat clockwise, which is also the order of play. */
export const nextSeat = (seat: Seat): Seat => ((seat + 1) % 4) as Seat
/** The seat opposite. */
export const partnerOf = (seat: Seat): Seat => ((seat + 2) % 4) as Seat

/** A bid of 0 tricks is nil. `blind` is true only for a blind nil. */
export interface Bid { tricks: number; blind: boolean }
/** One card played to a trick, and who played it. */
export interface Play { seat: Seat; card: Card }
/** A trick being played, with its cards in the order they were played. */
export interface Trick { leader: Seat; plays: Play[] }
/** A trick with all four cards played. */
export interface FinishedTrick extends Trick { winner: Seat }

/**
 * The full state of a hand, including everyone's cards. Only the server may hold it: people are sent a
 * view made by `src/server/view.ts`. Lists of four are indexed by seat.
 */
export interface HandState {
  dealer: Seat
  hands: Card[][]
  /** Whether each player's cards are face up to them. */
  looked: boolean[]
  blindEligible: boolean[]
  /** Blind nils chosen but possibly not yet announced. Secret until the bid appears. */
  blindCommitted: boolean[]
  bids: (Bid | null)[]
  turn: Seat
  phase: 'bidding' | 'trading' | 'playing' | 'done'
  /** Trading: the card each seat has confirmed. Secret until their partner has chosen too. */
  picks?: (Card | null)[]
  /** Trading: the card each seat got from its partner. */
  received?: (Card | null)[]
  trick: Trick
  lastTrick: FinishedTrick | null
  tricksTaken: number[]
  spadesBroken: boolean
  /** Every finished trick, oldest first. Missing from hands saved before bots existed. */
  played?: FinishedTrick[]
}

/** What a player can do during a hand. `look` turns their cards over, and `blind` goes blind nil. */
export type GameAction =
  | { type: 'look' }
  | { type: 'blind' }
  | { type: 'bid'; tricks: number }
  | { type: 'trade'; card: Card }
  | { type: 'play'; card: Card }

/** Why an action was refused. */
export type RuleCode =
  | 'not-your-turn' | 'wrong-phase' | 'must-look-first' | 'blind-unavailable'
  | 'bid-too-high' | 'illegal-card' | 'card-not-held'

/** Thrown when an action breaks the rules. `code` says which one. */
export class RuleError extends Error {
  code: RuleCode
  constructor(code: RuleCode) {
    super(code)
    this.code = code
  }
}

/**
 * Starts a hand with the player after the dealer bidding first.
 *
 * @param blindEligible Who may go blind nil, by seat. Everyone else sees their cards at once.
 */
export function startHand(hands: Card[][], dealer: Seat, blindEligible: boolean[]): HandState {
  const first = nextSeat(dealer)
  return {
    dealer,
    hands,
    looked: blindEligible.map(eligible => !eligible),
    blindEligible,
    blindCommitted: [false, false, false, false],
    bids: [null, null, null, null],
    turn: first,
    phase: 'bidding',
    trick: { leader: first, plays: [] },
    lastTrick: null,
    tricksTaken: [0, 0, 0, 0],
    spadesBroken: false,
    played: [],
  }
}

/** The most tricks this player may bid, given their partner's bid and the table's limit. */
export function maxBid(hand: HandState, seat: Seat, settings: Settings): number {
  return settings.teamBidCap ? 13 - (hand.bids[partnerOf(seat)]?.tricks ?? 0) : 13
}

/** Cards this player may play now; empty when it is not their turn to play. */
export function legalCards(hand: HandState, seat: Seat): Card[] {
  if (hand.phase !== 'playing' || hand.turn !== seat) return []
  const held = hand.hands[seat]!
  const led = hand.trick.plays[0]
  const preferred = led
    ? held.filter(c => suitOf(c) === suitOf(led.card))
    : held.filter(c => hand.spadesBroken || suitOf(c) !== 'S')
  return preferred.length > 0 ? preferred : [...held]
}

/**
 * Applies one player's action and returns the new state.
 *
 * @throws {RuleError} If the action is not allowed now.
 */
export function applyToHand(hand: HandState, seat: Seat, action: GameAction, settings: Settings): HandState {
  switch (action.type) {
    case 'look': return look(hand, seat)
    case 'blind': return startTrading(commitBlind(hand, seat), settings)
    case 'bid': return startTrading(placeBid(hand, seat, action.tricks, settings), settings)
    case 'trade': return tradeCard(hand, seat, action.card)
    case 'play': return playCard(hand, seat, action.card)
  }
}

/** Turns a player's cards face up, which gives up their chance of going blind nil. */
function look(hand: HandState, seat: Seat): HandState {
  if (hand.phase !== 'bidding' || hand.looked[seat] || hand.blindCommitted[seat]) throw new RuleError('wrong-phase')
  return { ...hand, looked: hand.looked.with(seat, true) }
}

/** Commits a player to blind nil. It can be chosen early, and is announced when their turn to bid comes. */
function commitBlind(hand: HandState, seat: Seat): HandState {
  if (hand.phase !== 'bidding') throw new RuleError('wrong-phase')
  if (!hand.blindEligible[seat] || hand.looked[seat] || hand.blindCommitted[seat]) {
    throw new RuleError('blind-unavailable')
  }
  return announceBlindBids({ ...hand, blindCommitted: hand.blindCommitted.with(seat, true) })
}

/** Checks and records an ordinary bid, including nil. */
function placeBid(hand: HandState, seat: Seat, tricks: number, settings: Settings): HandState {
  if (hand.phase !== 'bidding') throw new RuleError('wrong-phase')
  if (hand.turn !== seat) throw new RuleError('not-your-turn')
  if (!hand.looked[seat]) throw new RuleError('must-look-first')
  if (!Number.isInteger(tricks) || tricks < 0 || tricks > maxBid(hand, seat, settings)) {
    throw new RuleError('bid-too-high')
  }
  return announceBlindBids(recordBid(hand, { tricks, blind: false }))
}

/** Records the bid of the player on turn and moves on. */
function recordBid(hand: HandState, bid: Bid): HandState {
  const bids = hand.bids.with(hand.turn, bid)
  return {
    ...hand,
    bids,
    looked: hand.looked.with(hand.turn, true),
    turn: nextSeat(hand.turn),
    phase: bids.every(b => b !== null) ? 'playing' : 'bidding',
  }
}

/** Announces blind nils chosen early, for as long as the player on turn has chosen one. */
function announceBlindBids(hand: HandState): HandState {
  let h = hand
  while (h.phase === 'bidding' && h.blindCommitted[h.turn]) h = recordBid(h, { tricks: 0, blind: true })
  return h
}

/** Once every bid is in, partners trade a card if either of them went blind nil. */
function startTrading(hand: HandState, settings: Settings): HandState {
  if (hand.phase !== 'playing' || !settings.blindNilTrade || !hand.bids.some(b => b!.blind)) return hand
  return { ...hand, phase: 'trading', picks: [null, null, null, null], received: [null, null, null, null] }
}

/** The seats that must still choose a card to trade, in order. */
export function stillChoosing(hand: HandState): Seat[] {
  if (hand.phase !== 'trading') return []
  return SEATS.filter(s => hand.picks![s] === null && (hand.bids[s]!.blind || hand.bids[partnerOf(s)]!.blind))
}

/**
 * Records the card a player gives. The cards change hands only once both partners have chosen, so
 * neither can react to the other's choice. Play begins when every trade is complete.
 */
function tradeCard(hand: HandState, seat: Seat, card: Card): HandState {
  if (!stillChoosing(hand).includes(seat)) throw new RuleError('wrong-phase')
  if (!hand.hands[seat]!.includes(card)) throw new RuleError('card-not-held')
  const partner = partnerOf(seat)
  const theirs = hand.picks![partner]!
  let next: HandState = { ...hand, picks: hand.picks!.with(seat, card) }
  if (theirs !== null) {
    const swap = (s: Seat, out: Card, into: Card) => sortHand([...hand.hands[s]!.filter(c => c !== out), into])
    next = {
      ...next,
      hands: hand.hands.with(seat, swap(seat, card, theirs)).with(partner, swap(partner, theirs, card)),
      received: hand.received!.with(seat, theirs).with(partner, card),
    }
  }
  return stillChoosing(next).length > 0 ? next : { ...next, phase: 'playing' }
}

/** Plays a card. The fourth card finishes the trick, and its winner leads the next one. */
function playCard(hand: HandState, seat: Seat, card: Card): HandState {
  if (hand.phase !== 'playing') throw new RuleError('wrong-phase')
  if (hand.turn !== seat) throw new RuleError('not-your-turn')
  if (!hand.hands[seat]!.includes(card)) throw new RuleError('card-not-held')
  if (!legalCards(hand, seat).includes(card)) throw new RuleError('illegal-card')

  const trick: Trick = { leader: hand.trick.leader, plays: [...hand.trick.plays, { seat, card }] }
  const next: HandState = {
    ...hand,
    hands: hand.hands.with(seat, hand.hands[seat]!.filter(c => c !== card)),
    spadesBroken: hand.spadesBroken || suitOf(card) === 'S',
    trick,
    turn: nextSeat(seat),
  }
  if (trick.plays.length < 4) return next

  const winner = trickWinner(trick)
  const finished = { ...trick, winner }
  return {
    ...next,
    trick: { leader: winner, plays: [] },
    lastTrick: finished,
    played: [...(hand.played ?? []), finished],
    tricksTaken: next.tricksTaken.with(winner, next.tricksTaken[winner]! + 1),
    turn: winner,
    phase: next.hands.every(h => h.length === 0) ? 'done' : 'playing',
  }
}

/** Who wins a full trick: the highest spade, or else the highest card of the suit led. */
function trickWinner(trick: Trick): Seat {
  const led = suitOf(trick.plays[0]!.card)
  /** How strong a card is in this trick. Cards that can't win count as 0. */
  const strength = (card: Card) =>
    suitOf(card) === 'S' ? 100 + rankOf(card) : suitOf(card) === led ? rankOf(card) : 0
  return trick.plays.reduce((best, p) => (strength(p.card) > strength(best.card) ? p : best)).seat
}
