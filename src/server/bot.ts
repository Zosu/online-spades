/**
 * @file How bots think: choosing a bid, a card to trade and a card to play.
 *
 * Everything here is a plain calculation on what a person in the same seat could know, so bots can't
 * cheat. `botTurn.ts` builds that input and checks the answer, and `hub.ts` decides when bots act.
 *
 * - Easy counts high cards, and doesn't think about its partner.
 * - Medium works with its partner, and protects and attacks nils.
 * - Hard also remembers every card played, plays to the score, and tries to set the opponents.
 *
 * The numbers are estimates. After changing one, compare levels with `npm run simulate` (see
 * test/sim/run.ts).
 */

import type { Card, Suit } from '../shared/cards.ts'
import { FULL_DECK, rankOf, suitOf } from '../shared/cards.ts'
import type { FinishedTrick, GameAction, Play, Seat } from '../shared/hand.ts'
import { nextSeat, partnerOf, SEATS, teamOf } from '../shared/hand.ts'
import type { BotLevel, HandView, TableView } from '../shared/protocol.ts'

/** Everything a bot may know: what its seat is sent, and the finished tricks everyone saw. */
export interface BotInput {
  seat: Seat
  level: BotLevel
  view: TableView
  played: readonly FinishedTrick[]
}

/** Every suit, in display order. */
const SUITS: readonly Suit[] = ['H', 'S', 'D', 'C']
const ACE = 14
/** How many extra tricks Hard will try for, to stop the opponents making their contract. */
const MAX_TRICKS_TO_SET = 2

/** Chooses a bot's next action. The same input always gives the same action. */
export function decide(input: BotInput): GameAction {
  const hand = input.view.hand!
  if (hand.mustChoose) return { type: 'look' }
  if (hand.phase === 'bidding') return { type: 'bid', tricks: chooseBid(input, hand) }
  if (hand.phase === 'trading') return { type: 'trade', card: chooseTrade(input, hand.hands[input.seat]!) }
  return { type: 'play', card: input.level === 'easy' ? easyPlay(input, hand) : teamPlay(input, hand) }
}

/** Adds up a list of numbers. */
const sum = (numbers: readonly number[]) => numbers.reduce((a, b) => a + b, 0)
/** The cards of one suit. */
const ofSuit = (cards: readonly Card[], suit: Suit) => cards.filter(c => suitOf(c) === suit)

// Bidding

/** Chooses a bid from the hand, the bids so far and, for Hard, the score. Returns 0 for nil. */
function chooseBid(input: BotInput, hand: HandView): number {
  const cards = hand.hands[input.seat]!
  const most = hand.maxBid!
  /** Keeps an ordinary bid between 1 and the most allowed. */
  const normal = (tricks: number) => Math.min(most, Math.max(1, tricks))
  if (input.level === 'easy') return normal(countedTricks(cards))

  const { view, seat } = input
  const bids = view.seats.map(s => s.bid)
  const chances = trickChances(cards)
  // High cards may be spent covering a nil, so count only the tricks that are nearly sure.
  if (bids[partnerOf(seat)]?.tricks === 0) return normal(Math.floor(sum(chances.filter(c => c >= 0.7))))
  const expected = sum(chances)
  if (input.level === 'hard') {
    const enough = winningBid(input, expected)
    if (enough !== null) return normal(enough)
    if (nilIsWorthIt(input, nilRisk(cards), expected)) return 0
  } else if (view.settings.nilValue > 0 && nilRisk(cards) < 0.35) return 0

  const tricks = Math.floor(expected + 0.4)
  const others = bids.flatMap((b, s) => (s !== seat && b ? [b.tricks] : []))
  return normal(others.length === 3 && sum(others) + tricks > 13 ? tricks - 1 : tricks)
}

/** The lowest bid that wins the game if made, when the opponents cannot win this hand. Otherwise null. */
function winningBid({ seat, view }: BotInput, expected: number): number | null {
  const us = teamOf(seat)
  const them = us === 0 ? 1 : 0
  const { target, nilValue, blindNilValue, bagLimit } = view.settings
  const partner = view.seats[partnerOf(seat)]!.bid
  if (!partner) return null

  const theirBids = [nextSeat(seat), nextSeat(partnerOf(seat))].map(s => view.seats[s]!.bid)
  const theirNils = sum(theirBids.map(b => (b?.tricks === 0 ? (b.blind ? blindNilValue : nilValue) : 0)))
  const theirTricks = theirBids.includes(null) ? 13 : sum(theirBids.map(b => b!.tricks))
  // Bags add a point each, and there are at most 13.
  if (view.scores[them] + 10 * theirTricks + theirNils + 13 >= target) return null

  const bid = Math.max(1, Math.ceil((target - view.scores[us]) / 10) - partner.tricks)
  const bags = expected - bid
  if (bags < 0 || (bagLimit !== null && view.bags[us] + bags + 2 >= bagLimit)) return null
  return bid
}

/** Whether a nil should earn more than an ordinary bid, given its chance of failing. */
function nilIsWorthIt({ seat, view }: BotInput, risk: number, expected: number): boolean {
  const { nilValue } = view.settings
  const us = teamOf(seat)
  const partner = view.seats[partnerOf(seat)]!.bid
  // A partner with a strong hand can cover better.
  const chance = 1 - Math.min(1, risk * (partner && partner.tricks >= 4 ? 0.8 : 1))
  const behind = view.scores[us === 0 ? 1 : 0] - view.scores[us]
  // A team far behind needs to take chances, but only for a nil that is worth something.
  const boldness = behind >= 150 ? Math.min(30, 0.3 * nilValue) : 0
  return nilValue * (2 * chance - 1) > 10 * expected - boldness
}

/** The simple count a beginner uses. */
function countedTricks(cards: readonly Card[]): number {
  const spades = ofSuit(cards, 'S')
  const aces = cards.filter(c => rankOf(c) === ACE).length
  const kings = cards.filter(c => rankOf(c) === 13 && ofSuit(cards, suitOf(c)).length > 1).length
  const queen = spades.includes('QS') && spades.length > 2 ? 1 : 0
  return aces + kings + queen + Math.max(0, spades.length - 3)
}

/** The chance of each likely trick, from 0 to 1. */
function trickChances(cards: readonly Card[]): number[] {
  const chances: number[] = []
  const spades = ofSuit(cards, 'S')
  /** Whether the hand has the spade of this rank. */
  const holds = (rank: number) => spades.some(c => rankOf(c) === rank)
  if (holds(14)) chances.push(1)
  if (holds(13)) chances.push(spades.length > 1 ? 0.9 : 0.5)
  if (holds(12) && spades.length > 2) chances.push(0.75)
  if (holds(11) && spades.length > 3) chances.push(0.5)

  let low = spades.length - chances.length
  // The fourth spade and beyond tend to win once the others' spades are gone.
  for (let extra = spades.length - 3; extra > 0 && low > 0; extra--, low--) chances.push(extra > 1 ? 0.9 : 0.6)

  for (const suit of SUITS.filter(s => s !== 'S')) {
    const ranks = ofSuit(cards, suit).map(rankOf)
    const n = ranks.length
    if (ranks.includes(14)) chances.push(n <= 5 ? 0.95 : 0.75)
    if (ranks.includes(13)) chances.push(n === 1 ? 0.3 : n <= 5 ? 0.75 : 0.5)
    if (ranks.includes(12) && n > 2 && n < 6) chances.push(0.35)
    for (let short = 2 - n; short >= 0 && low > 0; short--, low--) chances.push(n === 2 ? 0.25 : 0.65)
  }
  return chances
}

/** How dangerous a nil would be. 0 is safe; 1 or more is hopeless. */
function nilRisk(cards: readonly Card[]): number {
  const spades = ofSuit(cards, 'S').map(rankOf)
  const danger = [1.2, 1, 0.6, 0.35, 0.2, 0.12]
  const spadeRisk = sum(spades.map(r => danger[ACE - r] ?? 0.03)) + Math.max(0, spades.length - 3) * 0.3
  const sideRisk = SUITS.filter(s => s !== 'S').map(suit =>
    // The lowest cards matter most, because they are what lets the others stay hidden.
    sum(ofSuit(cards, suit).map(rankOf).sort((a, b) => a - b).slice(0, 3).map((r, i) => Math.max(0, r - (5 + 2 * i)) * 0.05)))
  return spadeRisk + sum(sideRisk)
}

// Trading

/** The card to give a partner when one of the two has gone blind nil. */
function chooseTrade({ seat, view }: BotInput, cards: readonly Card[]): Card {
  if (view.seats[seat]!.bid!.blind) {
    // Whatever makes this hand safest to lose with.
    const riskWithout = (card: Card) => nilRisk(cards.filter(c => c !== card))
    return cards.reduce((a, b) => (riskWithout(b) < riskWithout(a) ? b : a))
  }
  // A low card is safest for partner. High ones are needed to cover them.
  const side = cards.filter(c => suitOf(c) !== 'S')
  /** How much giving this card away would hurt. Rank matters most, then how long its suit is. */
  const cost = (card: Card) => rankOf(card) * 20 + ofSuit(cards, suitOf(card)).length
  return (side.length > 0 ? side : cards).reduce((a, b) => (cost(b) < cost(a) ? b : a))
}

// Playing

/** Orders cards by how much they are worth keeping. Any spade outranks any other card. */
const worth = (card: Card) => rankOf(card) + (suitOf(card) === 'S' ? ACE : 0)
/** The card least worth keeping. */
const lowest = (cards: readonly Card[]) => cards.reduce((a, b) => (worth(b) < worth(a) ? b : a))
/** The card most worth keeping. */
const highest = (cards: readonly Card[]) => cards.reduce((a, b) => (worth(b) > worth(a) ? b : a))

/** Whether a card beats one already played. A card of another suit wins only if it is a spade. */
function beats(card: Card, other: Card): boolean {
  if (suitOf(card) === suitOf(other)) return rankOf(card) > rankOf(other)
  return suitOf(card) === 'S'
}

/** The play now winning the trick, if it has begun. */
const winning = (plays: readonly Play[]): Play | null =>
  plays.length === 0 ? null : plays.reduce((best, p) => (beats(p.card, best.card) ? p : best))

/** The cards that would take the lead in this trick, and those that would not. */
function split(hand: HandView): { winners: Card[]; losers: Card[] } {
  const best = winning(hand.trick.plays)
  return {
    winners: best ? hand.legal.filter(c => beats(c, best.card)) : [],
    losers: best ? hand.legal.filter(c => !beats(c, best.card)) : [],
  }
}

/** Easy's play: take tricks until the bid is made, then avoid them. */
function easyPlay({ seat, view }: BotInput, hand: HandView): Card {
  const { bid, tricks } = view.seats[seat]!
  const { winners, losers } = split(hand)
  if (tricks < bid!.tricks) {
    if (hand.trick.plays.length === 0) return highest(hand.legal)
    return lowest(winners.length > 0 ? winners : hand.legal)
  }
  return losers.length > 0 ? highest(losers) : lowest(hand.legal)
}

/** Play that works with a partner: protects and attacks nils, makes the contract, then avoids bags. */
function teamPlay(input: BotInput, hand: HandView): Card {
  const { seat, view } = input
  const partner = partnerOf(seat)
  const { plays } = hand.trick
  const best = winning(plays)
  const leading = best === null
  const last = plays.length === 3
  const { winners, losers } = split(hand)
  /** Whether a player bid nil and has taken no tricks so far. */
  const nilAlive = (s: Seat) => view.seats[s]!.bid!.tricks === 0 && view.seats[s]!.tricks === 0
  const unseen = unseenCards(input, hand)
  /** Whether no card still out could beat this one in its own suit. */
  const isMaster = (card: Card) => !unseen.some(c => suitOf(c) === suitOf(card) && rankOf(c) > rankOf(card))
  const out = input.level === 'hard' ? suitsRunOut(input, hand) : NOTHING_KNOWN
  /** Whether a player is known to be able to trump this suit. */
  const canRuff = (s: Seat, suit: Suit) => suit !== 'S' && out[s]!.has(suit) && !out[s]!.has('S') && unseen.some(c => suitOf(c) === 'S')

  if (nilAlive(seat)) return losers.length > 0 ? highest(losers) : lowest(hand.legal)

  if (nilAlive(partner)) {
    if (leading) return highestByRank(hand.legal)
    if (best.seat === partner) return lowest(winners.length > 0 ? winners : hand.legal)
    const partnerToPlay = plays.every(p => p.seat !== partner)
    if (partnerToPlay) {
      if (winners.length === 0) return lowest(hand.legal)
      const following = winners.filter(c => suitOf(c) === suitOf(plays[0]!.card))
      return following.length > 0 ? highest(following) : lowest(winners)
    }
  }

  const opponents = [nextSeat(seat), nextSeat(partner)]
  if (best && opponents.includes(best.seat) && nilAlive(best.seat)) {
    return losers.length > 0 ? highest(losers) : lowest(hand.legal)
  }

  const canSet = input.level === 'hard' && tricksToSet(input, hand) <= MAX_TRICKS_TO_SET
  const wantsTricks = teamNeeds(input, seat) > 0 || canSet || view.settings.bagLimit === null
  const next = nextSeat(seat)
  const partnerIsSafe = best?.seat === partner && (last || (isMaster(best.card) && !canRuff(next, suitOf(plays[0]!.card))))
  if (partnerIsSafe) {
    return wantsTricks || losers.length === 0 ? lowest(hand.legal) : highest(losers)
  }

  if (!wantsTricks) {
    if (leading) return lowest(hand.legal)
    if (losers.length > 0) return highest(losers)
    // Forced to win: if nobody can play over it, use the most dangerous card.
    return last ? highest(hand.legal) : lowest(hand.legal)
  }

  if (leading) return leadForTricks(hand, isMaster, suit => opponents.some(s => canRuff(s, suit)))
  if (winners.length === 0) return lowest(hand.legal)
  if (last || suitOf(winners[0]!) !== suitOf(plays[0]!.card)) return lowest(winners)
  const sure = winners.filter(isMaster)
  if (sure.length > 0) return lowest(sure)
  // Second to play leaves it to partner; third plays high to force out something better.
  return plays.length === 2 ? highest(winners) : lowest(hand.legal)
}

/** The highest card by rank alone, choosing another suit over a spade of the same rank. */
const highestByRank = (cards: readonly Card[]) =>
  cards.reduce((a, b) => (rankOf(b) > rankOf(a) || (rankOf(b) === rankOf(a) && suitOf(a) === 'S') ? b : a))

/** How many of the remaining tricks this team must take to stop the opponents making their contract. */
function tricksToSet(input: BotInput, hand: HandView): number {
  const needed = teamNeeds(input, nextSeat(input.seat))
  const left = hand.hands[input.seat]!.length
  return needed <= 0 || needed > left ? Infinity : left - needed + 1
}

/** How many more tricks the team in this seat must take to make its contract. */
function teamNeeds({ view }: BotInput, seat: Seat): number {
  const team = [seat, partnerOf(seat)].map(s => view.seats[s]!)
  const counted = team.filter(s => s.bid!.tricks > 0 || view.settings.failedNilCounts)
  return sum(team.map(s => s.bid!.tricks)) - sum(counted.map(s => s.tricks))
}

/**
 * Chooses a card to lead when the team wants tricks: a sure winner if there is one, otherwise a low card.
 *
 * @param isMaster Whether nothing still out can beat a card in its own suit.
 * @param isRuffed Whether an opponent is known to be able to trump a suit.
 */
function leadForTricks(hand: HandView, isMaster: (card: Card) => boolean, isRuffed: (suit: Suit) => boolean): Card {
  const all = hand.legal.filter(c => suitOf(c) !== 'S')
  const unruffed = all.filter(c => !isRuffed(suitOf(c)))
  const side = unruffed.length > 0 ? unruffed : all
  const sure = side.filter(isMaster)
  if (sure.length > 0) return highestByRank(sure)
  const spades = ofSuit(hand.legal, 'S')
  const sureSpades = spades.filter(isMaster)
  if (sureSpades.length > 0) return highest(sureSpades)
  if (side.length === 0) return lowest(hand.legal)
  // A low card from a short suit prepares a ruff without giving up a king or queen's protection.
  const suits = SUITS.map(s => ofSuit(side, s)).filter(s => s.length > 0)
  /** How much leading from this suit would hurt. */
  const cost = (suit: Card[]) => suit.length + (suit.some(c => rankOf(c) === 13 || rankOf(c) === 12) ? 3 : 0)
  return lowest(suits.reduce((a, b) => (cost(b) < cost(a) ? b : a)))
}

/** What Easy and Medium know about suits other players have run out of. */
const NOTHING_KNOWN: readonly ReadonlySet<Suit>[] = SEATS.map(() => new Set())

/** The suits each player has shown they no longer hold. */
function suitsRunOut({ played }: BotInput, hand: HandView): ReadonlySet<Suit>[] {
  const out = SEATS.map(() => new Set<Suit>())
  for (const { plays } of [...played, hand.trick]) {
    for (const p of plays) if (suitOf(p.card) !== suitOf(plays[0]!.card)) out[p.seat]!.add(suitOf(plays[0]!.card))
  }
  return out
}

/** Cards that could still be in another hand. Only Hard remembers earlier tricks. */
function unseenCards({ seat, level, played }: BotInput, hand: HandView): Card[] {
  const seen = new Set([...hand.hands[seat]!, ...hand.trick.plays.map(p => p.card)])
  if (level === 'hard') for (const t of played) for (const p of t.plays) seen.add(p.card)
  return FULL_DECK.filter(c => !seen.has(c))
}
