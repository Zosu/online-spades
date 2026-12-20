/**
 * @file The rules of a table: seats, hosting, settings, bots, watching, and starting and ending games.
 *
 * `applyCommand` takes a table and one person's request, and returns the new table or throws. It knows
 * nothing about connections or the database, which are in `hub.ts`. The rules of play are in
 * `src/shared`.
 *
 * Two things matter most for fairness:
 * - `visibleSeats` is the only place that decides whose cards someone may see.
 * - `seen` remembers whose cards each person has seen this hand, so that they can't then take over
 *   another player's seat.
 */

import type { Card, RandomInt } from '../shared/cards.ts'
import type { GameState, HandSummary } from '../shared/game.ts'
import { applyToGame, cancelHand, dealHand, newGame } from '../shared/game.ts'
import type { GameAction, Seat, Team } from '../shared/hand.ts'
import { nextSeat, SEATS } from '../shared/hand.ts'
import type { BotLevel, ClaimBlock, MissingSeat, TableCode, TableCommand, WatchTarget } from '../shared/protocol.ts'
import type { Settings } from '../shared/settings.ts'
import { DEFAULT_SETTINGS } from '../shared/settings.ts'

/** One seat, and who has it. */
export interface SeatState {
  occupant: string | null
  /** Whoever held this seat when the host opened it. They get it back if they return first. */
  reservedFor: string | null
  /** Set when a bot plays this seat. `occupant` is then the bot's own id. */
  bot?: { name: string; level: BotLevel } | null
}

/**
 * Everything about a table. It is saved whole in the database, so a field added later is missing from
 * older tables: make it optional, or fill it in when loading.
 */
export interface TableState {
  code: string
  phase: 'lobby' | 'playing' | 'gameOver'
  settings: Settings
  seats: SeatState[]
  /** Who acts as host now. */
  hostId: string | null
  /** Who gets hosting back when they return. */
  ownerId: string | null
  game: GameState | null
  /** Identifies the current deal, so late messages about an earlier one can be ignored. */
  handId: string | null
  /** Who made each bid this hand, even if someone else now holds the seat. */
  bidders: (string | null)[]
  watching: Record<string, WatchTarget>
  /** Which hands each person has seen during the current hand. */
  seen: Record<string, Seat[]>
  /** Set once a bot has played in the current game, which then stops counting in statistics. */
  statsOff?: boolean
  lastActivity: number
}

/** What a command depends on besides the table. It is passed in so that tests can control it. */
export interface Ctx {
  playerId: string
  connected: ReadonlySet<string>
  now: number
  deal: () => Card[][]
  randomInt: RandomInt
  newId: () => string
}

/** Something to add to statistics. Lists are by seat and hold player ids. */
export type TableEvent =
  | { t: 'handScored'; summary: HandSummary; occupants: string[]; bidders: string[] }
  | { t: 'gameFinished'; winner: Team; scores: [number, number]; occupants: string[] }

/** Thrown when a request is not allowed. `code` says why. */
export class TableError extends Error {
  code: TableCode
  constructor(code: TableCode) {
    super(code)
    this.code = code
  }
}

const NO_BIDDERS = [null, null, null, null]
/** One for each seat, so that a name is always free. */
const BOT_NAMES = ['Chip', 'Dot', 'Gizmo', 'Rusty']

/** Whether a person may sit here: nobody has the seat, or a bot is only filling in. */
export const isFree = (seat: SeatState): boolean => seat.occupant === null || Boolean(seat.bot)

/** An empty table, waiting in its lobby. */
export const newTable = (code: string, now: number): TableState => ({
  code,
  phase: 'lobby',
  settings: DEFAULT_SETTINGS,
  seats: SEATS.map(() => ({ occupant: null, reservedFor: null })),
  hostId: null,
  ownerId: null,
  game: null,
  handId: null,
  bidders: NO_BIDDERS,
  watching: {},
  seen: {},
  lastActivity: now,
})

/** The seat a person holds, or null if they have none. */
export function seatOf(table: TableState, playerId: string): Seat | null {
  return SEATS.find(s => table.seats[s]!.occupant === playerId) ?? null
}

/** The only definition of whose cards a person can see. */
export function visibleSeats(table: TableState, viewerId: string): Seat[] {
  const hand = table.game?.hand
  if (!hand) return []
  const seat = seatOf(table, viewerId)
  const target = seat ?? table.watching[viewerId]
  const wanted = target === undefined ? [] : target === 'all' ? SEATS : [target]
  return wanted.filter(s => hand.looked[s])
}

/** Why someone can't take a seat, or null if they can. */
export function claimBlock(table: TableState, viewerId: string, seat: Seat): ClaimBlock | null {
  if (seatOf(table, viewerId) !== null) return 'already-seated'
  if (!isFree(table.seats[seat]!)) return 'taken'
  if (hasSeenOther(table, viewerId, seat)) return 'seen-other-cards'
  return null
}

/** Whether someone has seen cards this hand other than those in the given seat. */
const hasSeenOther = (table: TableState, viewerId: string, seat: Seat) =>
  (table.seen[viewerId] ?? []).some(s => s !== seat)

/** The seats that must be filled, or their players return, before play can go on. */
export function missingSeats(table: TableState, connected: ReadonlySet<string>): MissingSeat[] {
  return SEATS.flatMap((seat): MissingSeat[] => {
    const { occupant, bot } = table.seats[seat]!
    if (occupant === null) return [{ seat, why: 'open' }]
    return bot || connected.has(occupant) ? [] : [{ seat, why: 'disconnected' }]
  })
}

/** Gives a returning person their reserved seat and, if they own the table, hosting. */
export function playerReturned(table: TableState, playerId: string): TableState {
  const t = structuredClone(table)
  const reserved = t.seats.findIndex(s => isFree(s) && s.reservedFor === playerId)
  if (reserved !== -1 && seatOf(t, playerId) === null) {
    t.seats[reserved] = { occupant: playerId, reservedFor: null }
    delete t.watching[playerId]
  }
  if (seatOf(t, playerId) !== null) {
    if (t.hostId === null) t.ownerId = playerId
    if (t.ownerId === playerId) t.hostId = playerId
  }
  return noteSeenCards(t)
}

/** Moves hosting from an absent host to the next connected player, if there is one. */
export function passHost(table: TableState, connected: ReadonlySet<string>): TableState {
  if (table.hostId === null || connected.has(table.hostId)) return table
  const next = nextOccupant(table, seatOf(table, table.hostId) ?? 3, connected)
  return next === null ? table : { ...table, hostId: next }
}

/** The next seated person clockwise, limited to `among` when given. */
function nextOccupant(table: TableState, from: Seat, among?: ReadonlySet<string>): string | null {
  for (let i = 0, s = nextSeat(from); i < 4; i++, s = nextSeat(s)) {
    const { occupant, bot } = table.seats[s]!
    if (occupant !== null && !bot && (!among || among.has(occupant))) return occupant
  }
  return null
}

/** Remembers whose cards everyone can see now. Changes the table it is given. */
function noteSeenCards(t: TableState): TableState {
  if (!t.game?.hand) {
    t.seen = {}
    return t
  }
  const people = new Set([...Object.keys(t.watching), ...t.seats.flatMap(s => s.occupant ?? [])])
  for (const id of people) {
    const visible = visibleSeats(t, id)
    if (visible.length > 0) t.seen[id] = [...new Set([...(t.seen[id] ?? []), ...visible])]
  }
  return t
}

/** Refuses a request by throwing a TableError. */
const refuse = (code: TableCode): never => { throw new TableError(code) }

/** Applies one person's request. Throws TableError or RuleError if it is not allowed. */
export function applyCommand(table: TableState, cmd: TableCommand, ctx: Ctx): { table: TableState; events: TableEvent[] } {
  const t = structuredClone(table)
  const events: TableEvent[] = []
  t.lastActivity = ctx.now

  switch (cmd.t) {
    case 'sit': sit(t, cmd.seat, ctx); break
    case 'stand': stand(t, ctx); break
    case 'settings':
      if (t.phase !== 'lobby') refuse('locked')
      requireHost(t, ctx)
      if (cmd.settings.spectatorView !== t.settings.spectatorView) t.watching = {}
      t.settings = cmd.settings
      break
    case 'start':
      if (t.phase !== 'lobby') refuse('stale')
      startGame(t, ctx)
      break
    case 'rematch':
      if (t.phase !== 'gameOver') refuse('stale')
      startGame(t, ctx)
      break
    case 'toLobby':
      if (t.phase !== 'gameOver') refuse('stale')
      requireHost(t, ctx)
      backToLobby(t)
      break
    case 'endGame':
      if (t.phase !== 'playing') refuse('stale')
      requireHost(t, ctx)
      backToLobby(t)
      break
    case 'deal': {
      const game = t.game
      if (t.phase !== 'playing' || !game || game.hand || game.handNumber !== cmd.handNumber) return refuse('stale')
      if (ctx.playerId !== t.hostId && ctx.playerId !== t.seats[game.nextDealer]!.occupant) refuse('not-dealer')
      requireEveryone(t, ctx)
      deal(t, game, ctx)
      break
    }
    case 'act':
      if (!t.handId || t.handId !== cmd.handId) refuse('stale')
      act(t, cmd.action, ctx, events)
      break
    case 'watch': watch(t, cmd.target, ctx); break
    case 'openSeat': {
      requireHost(t, ctx)
      const seat = t.seats[cmd.seat]!
      if (seat.occupant === null) return refuse('stale')
      if (seat.bot) {
        if (t.phase !== 'lobby') refuse('not-allowed')
        t.seats[cmd.seat] = { occupant: null, reservedFor: seat.reservedFor }
        break
      }
      if (ctx.connected.has(seat.occupant)) refuse('not-disconnected')
      t.seats[cmd.seat] = { occupant: null, reservedFor: seat.occupant }
      break
    }
    case 'bot': seatBot(t, cmd.seat, cmd.level, ctx); break
    case 'cancelHand':
      if (!t.game || !t.handId || t.handId !== cmd.handId) return refuse('stale')
      requireHost(t, ctx)
      if (missingSeats(t, ctx.connected).length === 0) refuse('not-paused')
      t.game = cancelHand(t.game)
      clearHand(t)
      break
  }
  return { table: noteSeenCards(t), events }
}

/** Refuses anyone but the host. */
function requireHost(t: TableState, ctx: Ctx) {
  if (t.hostId !== ctx.playerId) refuse('not-host')
}

/** Refuses unless all four seats are filled and connected. */
function requireEveryone(t: TableState, ctx: Ctx, code: TableCode = 'paused') {
  if (missingSeats(t, ctx.connected).length > 0) refuse(code)
}

/** Seats a person, or moves them to another seat in the lobby. The first to sit becomes host. */
function sit(t: TableState, seat: Seat, { playerId }: Ctx) {
  const current = seatOf(t, playerId)
  if (current === seat) refuse('stale')
  const block = claimBlock(t, playerId, seat)
  const movingInLobby = block === 'already-seated' && t.phase === 'lobby'
  if (movingInLobby && !isFree(t.seats[seat]!)) refuse('taken')
  if (block && !movingInLobby) refuse(block)

  const displaced = t.seats[seat]!.reservedFor
  if (current !== null) t.seats[current] = { occupant: null, reservedFor: null }
  t.seats[seat] = { occupant: playerId, reservedFor: null }
  delete t.watching[playerId]

  if (t.hostId === null) t.hostId = t.ownerId = playerId
  else if (t.ownerId === displaced) t.ownerId = t.hostId
}

/** Puts a bot in a seat, or changes the level of the one there. Someone it replaces can have the seat back. */
function seatBot(t: TableState, at: Seat, level: BotLevel, ctx: Ctx) {
  requireHost(t, ctx)
  const { occupant, reservedFor, bot } = t.seats[at]!
  if (bot) {
    bot.level = level
    return
  }
  if (occupant !== null && ctx.connected.has(occupant)) refuse('not-disconnected')
  const name = BOT_NAMES.find(n => t.seats.every(s => s.bot?.name !== n))!
  t.seats[at] = { occupant: `bot-${ctx.newId()}`, reservedFor: occupant ?? reservedFor, bot: { name, level } }
  if (t.phase === 'playing') t.statsOff = true
}

/**
 * Takes a person out of their seat, passing on hosting if it was theirs. If they have seen their cards
 * and spectators watch one hand, they go on watching it.
 */
function stand(t: TableState, { playerId, connected }: Ctx) {
  const seat = seatOf(t, playerId)
  if (seat === null) return refuse('stale')
  if (t.game?.hand?.looked[seat] && t.settings.spectatorView === 'one') t.watching[playerId] = seat
  t.seats[seat] = { occupant: null, reservedFor: null }
  if (t.hostId === playerId) t.hostId = nextOccupant(t, seat, connected) ?? nextOccupant(t, seat)
  if (t.ownerId === playerId) t.ownerId = t.hostId
  // With no people left, nobody could cancel the hand, and spectators who saw cards could never step in.
  if (t.game?.hand && t.seats.every(isFree)) {
    t.game = cancelHand(t.game)
    clearHand(t)
  }
}

/** Changes whose cards a spectator watches. During a hand they can choose once, and then not change. */
function watch(t: TableState, target: WatchTarget | null, { playerId }: Ctx) {
  const current = t.watching[playerId] ?? null
  if (current === target) refuse('stale')
  const rightKind = target === null || (target === 'all') === (t.settings.spectatorView === 'all')
  if (seatOf(t, playerId) !== null || !rightKind) refuse('not-allowed')
  if (t.game?.hand) {
    if (current !== null) refuse('locked')
    if (typeof target === 'number' && hasSeenOther(t, playerId, target)) refuse('seen-other-cards')
  }
  if (target === null) delete t.watching[playerId]
  else t.watching[playerId] = target
}

/** Starts a game with a random first dealer. */
function startGame(t: TableState, ctx: Ctx) {
  requireHost(t, ctx)
  requireEveryone(t, ctx, 'not-ready')
  t.phase = 'playing'
  t.statsOff = t.seats.some(s => s.bot)
  deal(t, newGame(t.settings, ctx.randomInt(4) as Seat), ctx)
}

/** Deals the next hand and gives it a new id. */
function deal(t: TableState, game: GameState, ctx: Ctx) {
  t.game = dealHand(game, ctx.deal())
  clearHand(t)
  t.handId = ctx.newId()
}

/** Forgets everything that belongs to one hand. */
function clearHand(t: TableState) {
  t.handId = null
  t.bidders = NO_BIDDERS
  t.seen = {}
}

/** Ends the game and returns everyone to the lobby. */
function backToLobby(t: TableState) {
  t.phase = 'lobby'
  t.game = null
  t.statsOff = false
  clearHand(t)
}

/** Passes a player's action to the game, and records the result if it ended a hand or the game. */
function act(t: TableState, action: GameAction, ctx: Ctx, events: TableEvent[]) {
  const seat = seatOf(t, ctx.playerId)
  if (seat === null) return refuse('not-seated')
  requireEveryone(t, ctx)

  const game = applyToGame(t.game!, seat, action)
  t.game = game
  if (action.type === 'bid' || action.type === 'blind') t.bidders = t.bidders.with(seat, ctx.playerId)
  if (game.hand) return

  const occupants = t.seats.map(s => s.occupant!)
  if (!t.statsOff) events.push({ t: 'handScored', summary: game.history.at(-1)!, occupants, bidders: t.bidders as string[] })
  clearHand(t)
  if (game.winner !== null) {
    t.phase = 'gameOver'
    if (!t.statsOff) events.push({ t: 'gameFinished', winner: game.winner, scores: game.scores, occupants })
  }
}
