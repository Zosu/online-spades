/**
 * @file Connects the bots' thinking in `bot.ts` to a real table.
 *
 * It decides which bot is due, gives it only what its seat may see, and replaces any answer that breaks
 * the rules. The timing is in `hub.ts`.
 */

import type { GameAction, Seat } from '../shared/hand.ts'
import type { Card } from '../shared/cards.ts'
import { rankOf } from '../shared/cards.ts'
import { SEATS, stillChoosing } from '../shared/hand.ts'
import type { HandView } from '../shared/protocol.ts'
import type { BotInput } from './bot.ts'
import { decide } from './bot.ts'
import type { TableState } from './table.ts'
import { viewFor } from './view.ts'

/** The bot that should act next, if any. Looking at cards and trading do not wait for a turn. */
export function botToAct(table: TableState): Seat | null {
  const hand = table.game?.hand
  if (!hand) return null
  /** Whether a bot plays this seat. */
  const isBot = (seat: Seat) => Boolean(table.seats[seat]!.bot)
  if (hand.phase === 'trading') return stillChoosing(hand).find(isBot) ?? null
  const toLook = hand.phase === 'bidding'
    ? SEATS.find(s => isBot(s) && !hand.looked[s] && !hand.blindCommitted[s])
    : undefined
  return toLook ?? (isBot(hand.turn) ? hand.turn : null)
}

/** What the bot in this seat may know. Built from the view a person there would be sent. */
export function botInput(table: TableState, seat: Seat): BotInput {
  const { occupant, bot } = table.seats[seat]!
  return {
    seat,
    level: bot!.level,
    view: viewFor(table, occupant!, new Map(), [], new Set()),
    played: table.game!.hand!.played ?? [],
  }
}

/** A bot's next action. Anything that fails or breaks the rules is replaced, so a bot can never block a hand. */
export function botAction(table: TableState, seat: Seat, choose: typeof decide = decide): {
  action: GameAction
  fellBack: 'threw' | 'illegal' | null
} {
  const input = botInput(table, seat)
  const hand = input.view.hand!
  try {
    const action = choose(input)
    return isLegal(action, hand, seat) ? { action, fellBack: null } : { action: safeAction(hand, seat), fellBack: 'illegal' }
  } catch (error) {
    console.error('Bot strategy failed', error)
    return { action: safeAction(hand, seat), fellBack: 'threw' }
  }
}

/** Whether a bot's choice is allowed, judged from the same view the bot had. */
function isLegal(action: GameAction, hand: HandView, seat: Seat): boolean {
  switch (action.type) {
    case 'look': return hand.mustChoose
    case 'blind': return false
    case 'bid': return hand.maxBid !== null && Number.isInteger(action.tricks) && action.tricks >= 0 && action.tricks <= hand.maxBid
    case 'trade': return hand.phase === 'trading' && hand.hands[seat]!.includes(action.card)
    case 'play': return hand.legal.includes(action.card)
  }
}

/** The lowest card by rank. */
const lowest = (cards: readonly Card[]) => cards.reduce((a, b) => (rankOf(b) < rankOf(a) ? b : a))

/** A simple action that is always legal, for when a bot's own choice can't be used. */
function safeAction(hand: HandView, seat: Seat): GameAction {
  if (hand.mustChoose) return { type: 'look' }
  if (hand.maxBid !== null) return { type: 'bid', tricks: Math.min(1, hand.maxBid) }
  if (hand.phase === 'trading') return { type: 'trade', card: lowest(hand.hands[seat]!) }
  return { type: 'play', card: lowest(hand.legal) }
}
