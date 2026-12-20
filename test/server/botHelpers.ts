/**
 * @file Helpers for testing bots: tables full of them, and positions to think about.
 */

import type { Card, RandomInt } from '../../src/shared/cards.ts'
import { dealCards, FULL_DECK } from '../../src/shared/cards.ts'
import { newGame } from '../../src/shared/game.ts'
import type { FinishedTrick, HandState, Seat } from '../../src/shared/hand.ts'
import { SEATS } from '../../src/shared/hand.ts'
import type { BotLevel, TableCommand } from '../../src/shared/protocol.ts'
import type { Settings } from '../../src/shared/settings.ts'
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts'
import type { BotInput } from '../../src/server/bot.ts'
import { botInput } from '../../src/server/botTurn.ts'
import type { TableState } from '../../src/server/table.ts'
import { applyCommand, newTable } from '../../src/server/table.ts'
import { seeded } from './playthrough.ts'

/** Four bots ready to start. "sim" stands in for the host, who has no seat. */
export function botTable(levels: readonly BotLevel[], settings: Partial<Settings> = {}): TableState {
  return {
    ...newTable('ABCDE', 0),
    settings: { ...DEFAULT_SETTINGS, blindNilDeficit: null, ...settings },
    seats: levels.map((level, i) => ({ occupant: `bot-${i}`, reservedFor: null, bot: { name: `Bot ${i}`, level } })),
    hostId: 'sim',
    ownerId: 'sim',
  }
}

/** Runs one command as the stand-in host or a bot. */
export const runBots = (table: TableState, playerId: string, cmd: TableCommand, random: RandomInt): TableState =>
  applyCommand(table, cmd, {
    playerId, connected: new Set(), now: 1, deal: () => dealCards(random), randomInt: random, newId: () => `h${random(1e9)}`,
  }).table

/** A point in a hand, seen from seat 0. Anything left out gets an ordinary value. */
interface Position {
  level: BotLevel
  /** Seat 0's cards. */
  hand: Card[]
  /** By seat. Null means still to bid; a 0 is nil. */
  bids: (number | null)[]
  tricks: number[]
  /** Cards already played to this trick, in order, ending with seat 3. */
  trick: Card[]
  played: FinishedTrick[]
  scores: [number, number]
  bags: [number, number]
  settings: Partial<Settings>
}

/** What a bot in seat 0 knows when it is its turn. */
export function position(p: Partial<Position> & { hand: Card[] }): BotInput {
  const { level = 'medium', hand, bids = [3, 3, 3, 3], tricks = [0, 0, 0, 0], trick = [], played = [], scores = [0, 0], bags = [0, 0], settings = {} } = p
  const used = new Set([...hand, ...trick, ...played.flatMap(t => t.plays.map(x => x.card))])
  const rest = FULL_DECK.filter(c => !used.has(c))
  const first = (4 - trick.length) % 4
  const state: HandState = {
    dealer: 3,
    hands: SEATS.map(s => (s === 0 ? hand : rest.filter((_, i) => i % 3 === s - 1).slice(0, hand.length))),
    looked: [true, true, true, true],
    blindEligible: [false, false, false, false],
    blindCommitted: [false, false, false, false],
    bids: bids.map(b => (b === null ? null : { tricks: b, blind: false })),
    turn: 0,
    phase: bids.includes(null) ? 'bidding' : 'playing',
    trick: { leader: first as Seat, plays: trick.map((card, i) => ({ seat: (first + i) as Seat, card })) },
    lastTrick: played.at(-1) ?? null,
    tricksTaken: tricks,
    spadesBroken: true,
    played,
  }
  const table = botTable([level, level, level, level], settings)
  return botInput({ ...table, phase: 'playing', handId: 'h', game: { ...newGame(table.settings, 3), scores, bags, hand: state } }, 0)
}

/** A repeatable random source. */
export const random = seeded
