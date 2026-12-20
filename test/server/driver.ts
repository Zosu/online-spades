/**
 * @file Helpers for testing tables without a server: named players, and shortcuts to common situations.
 *
 * Ann, Bob, Cat and Dan play. Eve and Fay watch.
 */

import { SEATS, stillChoosing } from '../../src/shared/hand.ts'
import type { GameAction, Seat } from '../../src/shared/hand.ts'
import type { BotLevel, TableCommand } from '../../src/shared/protocol.ts'
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts'
import type { Settings } from '../../src/shared/settings.ts'
import { applyCommand, newTable } from '../../src/server/table.ts'
import type { Ctx, TableState } from '../../src/server/table.ts'
import { SUITED } from '../helpers.ts'

/** The four players, by seat. */
export const PLAYERS = ['ann', 'bob', 'cat', 'dan']
/** The players and the two spectators. */
export const EVERYONE = [...PLAYERS, 'eve', 'fay']
/** Anyone may go blind nil, so that tests don't have to play until a team trails. */
const SETTINGS: Settings = { ...DEFAULT_SETTINGS, blindNilDeficit: null }
let ids = 0

/** Ann to Dan sit in seats 0 to 3; Eve and Fay watch. The first dealer is seat 3, so Ann starts. */
export function runFull(table: TableState, playerId: string, cmd: TableCommand, over: { connected?: string[] } & Partial<Omit<Ctx, 'connected'>> = {}) {
  const { connected = EVERYONE, ...rest } = over
  return applyCommand(table, cmd, {
    playerId, now: 1, deal: () => SUITED, randomInt: () => 3, newId: () => `hand-${++ids}`, connected: new Set(connected), ...rest,
  })
}
/** Like `runFull`, but returns only the table. */
export const run = (...args: Parameters<typeof runFull>) => runFull(...args).table

/** A lobby with all four players seated. */
export const lobby4 = (settings: Partial<Settings> = {}) => {
  const t = SEATS.reduce((state, seat) => run(state, PLAYERS[seat]!, { t: 'sit', seat }), newTable('ABCDE', 0))
  return run(t, 'ann', { t: 'settings', settings: { ...SETTINGS, ...settings } })
}
/** A game whose first hand has just been dealt. */
export const playing = (settings: Partial<Settings> = {}) => run(lobby4(settings), 'ann', { t: 'start' })

/** A player's action in the current hand. */
export const actAs = (t: TableState, playerId: string, action: GameAction) =>
  run(t, playerId, { t: 'act', handId: t.handId!, action })

/** Who is in each seat. */
export const occupants = (t: TableState) => t.seats.map(s => s.occupant)

/** Everyone who still can looks at their cards. */
export const allLooked = (t: TableState) =>
  SEATS.reduce((s, seat) => (s.game!.hand!.looked[seat] || s.game!.hand!.blindCommitted[seat] ? s : actAs(s, occupants(s)[seat]!, { type: 'look' })), t)

/** Everyone looks and bids: seat 1 bids 13, the rest nil. After a blind nil, partners trade their first cards. */
export function allBid(t: TableState): TableState {
  let s = allLooked(t)
  while (s.game!.hand!.phase === 'bidding') {
    const { turn } = s.game!.hand!
    s = actAs(s, occupants(s)[turn]!, { type: 'bid', tricks: turn === 1 ? 13 : 0 })
  }
  return allTraded(s)
}

/** Ann has gone blind nil, so she and Cat are about to trade. Ann holds the hearts and Cat the diamonds. */
export function trading(settings: Partial<Settings> = {}): TableState {
  let t = allLooked(actAs(playing(settings), 'ann', { type: 'blind' }))
  for (const who of ['bob', 'cat', 'dan']) t = actAs(t, who, { type: 'bid', tricks: 3 })
  return t
}

/** Everyone who must trade gives their first card. */
export const allTraded = (t: TableState) =>
  stillChoosing(t.game!.hand!).reduce((s, seat) => actAs(s, occupants(s)[seat]!, { type: 'trade', card: t.game!.hand!.hands[seat]![0]! }), t)

/** Plays the hand to its end and returns the last command's full result. */
export function finishHand(t: TableState) {
  let r = { table: allBid(t), events: [] as ReturnType<typeof runFull>['events'] }
  while (r.table.game?.hand) {
    const { hand } = r.table.game
    const card = hand.hands[hand.turn]![0]!
    r = runFull(r.table, occupants(r.table)[hand.turn]!, { t: 'act', handId: r.table.handId!, action: { type: 'play', card } })
  }
  return r
}

/** The next dealer deals. */
export const dealNext = (t: TableState) =>
  run(t, occupants(t)[t.game!.nextDealer]!, { t: 'deal', handNumber: t.game!.handNumber })

/** Options for `run` with some people disconnected. */
export const without = (...names: string[]) => ({ connected: EVERYONE.filter(n => !names.includes(n)) })
/** A number as a seat. */
export const seat = (n: number) => n as Seat

/** Puts a bot in a seat, as the host. */
export const withBot = (t: TableState, at: number, level: BotLevel = 'medium', over: Parameters<typeof runFull>[3] = {}) => {
  const after = run(t, 'ann', { t: 'bot', seat: seat(at), level }, over)
  if (!after.seats[at]!.bot) throw new Error('No bot was seated')
  return after
}

/** Ann alone with three bots. */
export const annAndBots = (settings: Partial<Settings> = {}) => {
  const t = run(run(newTable('ABCDE', 0), 'ann', { t: 'sit', seat: 0 }), 'ann', { t: 'settings', settings: { ...SETTINGS, ...settings } })
  return [1, 2, 3].reduce((state, s) => withBot(state, s), t)
}
