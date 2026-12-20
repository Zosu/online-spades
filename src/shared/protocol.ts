/**
 * @file What browsers and the server say to each other, over the WebSocket and the web API.
 *
 * Browsers send a `ClientMsg` and the server answers with `ServerMsg`s. Nothing from a browser is
 * trusted: `clientMsgSchema` checks its shape here, and the rules in `src/server/table.ts` and
 * `hand.ts` then check whether it is allowed.
 *
 * When changing a message, remember that pages opened before an update keep using the old form until
 * they reload.
 */

import { z } from 'zod'
import type { Card } from './cards.ts'
import { FULL_DECK } from './cards.ts'
import type { Face } from './face.ts'
import type { HandSummary } from './game.ts'
import type { Bid, FinishedTrick, GameAction, RuleCode, Seat, Team, Trick } from './hand.ts'
import { EMOJI, PHRASES } from './phrases.ts'
import type { Settings } from './settings.ts'
import { settingsSchema } from './settings.ts'

/** How strong a bot can be, weakest first. */
export const BOT_LEVELS = ['easy', 'medium', 'hard'] as const
export type BotLevel = (typeof BOT_LEVELS)[number]

/** Everything a person can ask a table to do. `sit` also claims an open seat during a game. */
export type TableCommand =
  | { t: 'sit'; seat: Seat }
  | { t: 'stand' }
  | { t: 'settings'; settings: Settings }
  | { t: 'start' }
  | { t: 'deal'; handNumber: number }
  | { t: 'act'; handId: string; action: GameAction }
  | { t: 'watch'; target: WatchTarget | null }
  | { t: 'openSeat'; seat: Seat }
  /** Adds a bot, or changes the level of the one already there. */
  | { t: 'bot'; seat: Seat; level: BotLevel }
  | { t: 'cancelHand'; handId: string }
  | { t: 'endGame' }
  | { t: 'rematch' }
  | { t: 'toLobby' }

/** One player's hand, or all four. */
export type WatchTarget = Seat | 'all'

/** Why someone cannot take a seat. */
export type ClaimBlock = 'seen-other-cards' | 'already-seated' | 'taken'

/** Why the table refused a request. 'stale' means it no longer applied, such as a second tap. */
export type TableCode =
  | ClaimBlock
  | 'stale' | 'not-host' | 'not-dealer' | 'not-seated' | 'paused' | 'not-paused'
  | 'not-ready' | 'locked' | 'not-allowed' | 'not-disconnected'

/** Every reason a request can be refused, including the game's own rules and the server's limits. */
export type RefusalCode = TableCode | RuleCode | 'too-fast' | 'bad-message' | 'server-error'

/** A seat that is holding the game up, because it is open or its player has lost their connection. */
export interface MissingSeat { seat: Seat; why: 'open' | 'disconnected' }

/** What everyone may know about a player. It never includes their player code. */
export interface PublicPlayer {
  id: string
  name: string
  face: Face
  /** Set only for bots. */
  bot?: BotLevel
}

/** One seat as a particular person sees it. Nothing here is secret. */
export interface SeatView {
  player: PublicPlayer | null
  connected: boolean
  isHost: boolean
  bid: Bid | null
  tricks: number
  cardCount: number
  /** Why the viewer cannot take this seat, or null if they can. */
  claim: ClaimBlock | null
}

/** The hand in progress, as a particular person sees it. */
export interface HandView {
  handId: string
  dealer: Seat
  turn: Seat
  phase: 'bidding' | 'trading' | 'playing'
  trick: Trick
  spadesBroken: boolean
  /** Trading: the seats that must still choose a card. Everyone may know this. */
  choosing: Seat[]
  /** Null for every hand the viewer may not see. */
  hands: (Card[] | null)[]
  /** The rest describe only the viewer's own position. */
  mustChoose: boolean
  blindCommitted: boolean
  legal: Card[]
  maxBid: number | null
  /** The card the viewer has confirmed, only while trading. */
  gave: Card | null
  /** The card the viewer got in this hand's trade. */
  received: Card | null
}

/** Someone at the table without a seat, and whose cards they are watching. */
export interface SpectatorView extends PublicPlayer { watching: WatchTarget | null }

/** One person's view of the table. It never contains cards they may not see. */
export interface TableView {
  code: string
  phase: 'lobby' | 'playing' | 'gameOver'
  settings: Settings
  you: { id: string; seat: Seat | null; isHost: boolean; watching: WatchTarget | null }
  seats: SeatView[]
  spectators: SpectatorView[]
  missing: MissingSeat[]
  scores: [number, number]
  bags: [number, number]
  handNumber: number
  nextDealer: Seat | null
  hand: HandView | null
  lastTrick: FinishedTrick | null
  lastSummary: HandSummary | null
  winner: Team | null
  /** Whether this game no longer counts in statistics, because a bot has played in it. */
  statsOff: boolean
}

export type MessageKind = 'emoji' | 'phrase'
/** Sends a message, by its position in EMOJI or PHRASES. */
export interface SayCommand { t: 'say'; kind: MessageKind; index: number }
/** Anything a browser can ask for. */
export type ClientCommand = TableCommand | SayCommand
/** What a browser sends. `id` is repeated in a refusal, to show which request it answers. */
export interface ClientMsg { id: number; cmd: ClientCommand }

/**
 * What the server sends. `hello` comes first and names the installed version. `replaced` means the same
 * player has opened the table somewhere else.
 */
export type ServerMsg =
  | { t: 'hello'; buildId: string }
  | { t: 'view'; view: TableView }
  | { t: 'said'; from: string; kind: MessageKind; index: number }
  | { t: 'refused'; id: number; code: RefusalCode }
  | { t: 'replaced' }
  | { t: 'pong' }

const seat = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)])
const handId = z.string().max(64)
/** A position in one of the message lists. */
const index = (list: readonly string[]) => z.int().min(0).max(list.length - 1)

const card = z.enum(FULL_DECK as [Card, ...Card[]])

const action = z.discriminatedUnion('type', [
  z.object({ type: z.literal('look') }),
  z.object({ type: z.literal('blind') }),
  z.object({ type: z.literal('bid'), tricks: z.int().min(0).max(13) }),
  z.object({ type: z.literal('trade'), card }),
  z.object({ type: z.literal('play'), card }),
])

const command = z.union([
  z.object({ t: z.literal('say'), kind: z.literal('emoji'), index: index(EMOJI) }),
  z.object({ t: z.literal('say'), kind: z.literal('phrase'), index: index(PHRASES) }),
  z.discriminatedUnion('t', [
    z.object({ t: z.literal('sit'), seat }),
    z.object({ t: z.literal('stand') }),
    z.object({ t: z.literal('settings'), settings: settingsSchema }),
    z.object({ t: z.literal('start') }),
    z.object({ t: z.literal('deal'), handNumber: z.int().min(0) }),
    z.object({ t: z.literal('act'), handId, action }),
    z.object({ t: z.literal('watch'), target: z.union([seat, z.literal('all'), z.null()]) }),
    z.object({ t: z.literal('openSeat'), seat }),
    z.object({ t: z.literal('bot'), seat, level: z.enum(BOT_LEVELS) }),
    z.object({ t: z.literal('cancelHand'), handId }),
    z.object({ t: z.literal('endGame') }),
    z.object({ t: z.literal('rematch') }),
    z.object({ t: z.literal('toLobby') }),
  ]),
])

/** Checks everything a browser sends over the WebSocket, apart from pings. */
export const clientMsgSchema: z.ZodType<ClientMsg> = z.object({ id: z.int(), cmd: command })

/** A player's statistics, over every game that counted. */
export interface Stats {
  games: number
  wins: number
  /** Non-nil bids, and how many the team made. */
  contracts: number
  contractsMade: number
  nils: number
  nilsMade: number
  blindNils: number
  blindNilsMade: number
  hands: number
  bags: number
  best: number | null
  worst: number | null
}
