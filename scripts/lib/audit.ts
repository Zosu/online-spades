/**
 * @file Replays games from the server's log and checks that the rules were followed.
 *
 * The cards are checked by separate code, not by the game's own rules engine, so that a fault in the
 * engine would show. Scores are checked with the game's `scoreHand`, which has its own unit tests.
 *
 * If the log's format changes in `src/server/log.ts` or `src/server/hub.ts`, change this file too.
 */

import type { Card, Suit } from '../../src/shared/cards.ts'
import { FULL_DECK, rankOf, suitOf } from '../../src/shared/cards.ts'
import type { Bid } from '../../src/shared/hand.ts'
import { scoreHand } from '../../src/shared/scoring.ts'
import type { Settings } from '../../src/shared/settings.ts'
import { DEFAULT_SETTINGS, settingsSchema } from '../../src/shared/settings.ts'

/** One line of the game's log. */
export interface Entry { at: number; event: string; fields: Record<string, string> }

/** What was found out about one finished hand. Bids, tricks and scores are as the log wrote them. */
export interface HandReport {
  table: string; hand: string; endedAt: number
  bids: string; tricks: string; scores: string
  trades: number
  /** Rules broken, or results that don't match the cards. */
  problems: string[]
  /** Why part of the hand could not be checked. */
  notes: string[]
}
/** Everything the audit found. */
export interface Audit {
  hands: HandReport[]
  /** Pauses, by table. */
  pauses: { table: string; at: number; seconds: number | null; missing: string }[]
  /** Server start/stop events seen in the log. */
  restarts: { at: number; event: 'started' | 'stopped'; detail: string }[]
  /** How often each kind of event that deserves a look happened. */
  warnings: Entry[]
  drops: number
  finished: { table: string; at: number; scores: string }[]
}

/** Events that can mean something went wrong. */
const WARNINGS = new Set(['client-error', 'bot-fallback', 'bot-retry', 'flood', 'limited', 'log-limited', 'turned-away', 'refused'])
/** Refusals that are nearly always a double tap. */
const HARMLESS = new Set(['stale', 'not-your-turn'])

/** Reads `journalctl -o short-iso-precise`, skipping lines that aren't from the game's own log. */
export function parseLog(text: string): Entry[] {
  return text.split(/\r?\n/).flatMap(row => {
    const line = /^(\d{4}-\S+) \S+ [^:]+: ([a-z][a-z-]*)((?: \w+=(?:"(?:[^"\\]|\\.)*"|\S+))*)$/.exec(row)
    const at = line ? Date.parse(line[1]!) : NaN
    if (!line || Number.isNaN(at)) return []
    const fields = Object.fromEntries([...line[3]!.matchAll(/ (\w+)=("(?:[^"\\]|\\.)*"|\S+)/g)].map(([, name, value]) => [name!, unquote(value!)]))
    return [{ at, event: line[2]!, fields }]
  })
}

/** Reads a value as the log writes it, with or without quotes. */
function unquote(value: string): string {
  if (!value.startsWith('"')) return value
  // The log also escapes hidden characters, in a form JSON does not know.
  return JSON.parse(value.replace(/\\u\{[0-9a-f]+\}/g, '?')) as string
}

/** One card played, and by which seat. */
interface Play { seat: number; card: Card }
/** What is known about one table while reading through the log. */
interface Progress {
  settings: Settings | null
  /** Null when the log began after this game did. */
  totals: { scores: [number, number]; bags: [number, number] } | null
  /** Whether the log shows this hand from its start. */
  whole: boolean
  plays: Play[]
  bids: Map<number, string>
  trades: number
}

/**
 * Goes through the log in order, following each table separately.
 *
 * @param entries Log entries, oldest first.
 */
export function audit(entries: readonly Entry[]): Audit {
  const tables = new Map<string, Progress>()
  const result: Audit = { hands: [], pauses: [], restarts: [], warnings: [], drops: 0, finished: [] }
  const limited = new Set<string>()
  for (const entry of entries) {
    const { at, event, fields } = entry
    const { table } = fields
    if (event === 'started' || event === 'stopped') {
      result.restarts.push({ at, event, detail: fields.build ?? fields.signal ?? '' })
    }
    if (WARNINGS.has(event) && !(event === 'refused' && HARMLESS.has(fields.why ?? ''))) result.warnings.push(entry)
    if (event === 'left' && fields.code === '1006') result.drops++
    if (!table) continue
    const t: Progress = tables.get(table) ?? { settings: null, totals: null, whole: false, plays: [], bids: new Map(), trades: 0 }
    tables.set(table, t)
    const newHand = (whole: boolean) => { t.whole = whole; t.plays = []; t.bids = new Map(); t.trades = 0 }

    // A new table has the usual settings, and logs them only once someone changes them.
    if (event === 'table-created') t.settings = DEFAULT_SETTINGS
    else if (event === 'log-limited') limited.add(table)
    else if (event === 'paused') result.pauses.push({ table, at, seconds: null, missing: fields.missing ?? '' })
    else if (event === 'resumed') {
      const pause = result.pauses.findLast(p => p.table === table && p.seconds === null)
      if (pause) pause.seconds = Math.round((at - pause.at) / 1000)
    } else if (event === 'game-finished') result.finished.push({ table, at, scores: fields.scores ?? '' })
    else if (event === 'hand-scored') {
      result.hands.push(checkHand(table, entry, t, limited.delete(table)))
      newHand(false)
    } else if (event === 'command') {
      const seat = Number(fields.seat)
      switch (fields.cmd) {
        case 'settings': t.settings = settingsSchema.safeParse(tryJson(fields.settings)).data ?? null; break
        case 'start': case 'rematch':
          t.totals = { scores: [0, 0], bags: [0, 0] }
          newHand(true)
          break
        case 'deal': newHand(true); break
        case 'act':
          if (fields.type === 'play') t.plays.push({ seat, card: fields.card as Card })
          else if (fields.type === 'bid') t.bids.set(seat, fields.tricks ?? '')
          else if (fields.type === 'blind') t.bids.set(seat, 'blind')
          else if (fields.type === 'trade') t.trades++
      }
    }
  }
  return result
}

/** Parses JSON, or returns null if it is not valid. */
function tryJson(text: string | undefined): unknown {
  try { return JSON.parse(text ?? '') } catch { return null }
}

/**
 * Checks one scored hand against what was logged before it, and updates the table's running totals.
 *
 * @param linesMissing Whether the log left lines out, so the cards can't be checked.
 */
function checkHand(table: string, { at, fields }: Entry, t: Progress, linesMissing: boolean): HandReport {
  const { bids = '', tricks = '', scores = '', hand = '?' } = fields
  const report: HandReport = { table, hand, endedAt: at, bids, tricks, scores, trades: t.trades, problems: [], notes: [] }
  const { problems, notes } = report
  const parsedBids = bids.split(' ').map((b): Bid => (b === 'blind' ? { tricks: 0, blind: true } : { tricks: Number(b), blind: false }))
  const logged = tricks.split(' ').map(Number)

  if (linesMissing) notes.push('some lines were left out of the log, so the cards were not checked')
  else if (!t.whole) notes.push('the log starts partway through, so the cards were not checked')
  else {
    const bidList = [0, 1, 2, 3].map(s => t.bids.get(s) ?? 'none').join(' ')
    if (bidList !== bids) problems.push(`bids made were ${bidList}, but ${bids} was scored`)
    problems.push(...checkCards(t.plays, logged))
    const blindPairs = (parsedBids[0]?.blind || parsedBids[2]?.blind ? 1 : 0) + (parsedBids[1]?.blind || parsedBids[3]?.blind ? 1 : 0)
    if (t.settings) {
      const expectedTrades = t.settings.blindNilTrade ? blindPairs * 2 : 0
      if (t.trades !== expectedTrades) problems.push(`${t.trades} cards were traded, but ${expectedTrades} were expected`)
    } else if (t.trades > blindPairs * 2 || t.trades % 2 !== 0) {
      problems.push(`${t.trades} cards were traded, which does not match ${blindPairs} blind-nil pair(s)`)
    }
  }

  if (!t.totals) {
    notes.push('the log starts after this game began, so its score was not checked')
    return report
  }
  if (!t.settings) notes.push('no settings in the log, so the usual ones were assumed for the score')
  const teams = scoreHand(parsedBids, logged, t.totals.bags, t.settings ?? DEFAULT_SETTINGS)
  const expected = t.totals.scores.map((s, team) => s + teams[team]!.points).join(' ')
  if (expected !== scores) problems.push(`the score should be ${expected}, but ${scores} was recorded`)
  // Carries on from what was recorded, so that one wrong hand isn't reported again for every later one.
  const [a = 0, b = 0] = scores.split(' ').map(Number)
  t.totals = { scores: [a, b], bags: [teams[0].bagsCarried, teams[1].bagsCarried] }
  return report
}

/** Replays the cards without using the game's own rules engine, so that a fault in it would show. */
function checkCards(plays: readonly Play[], logged: readonly number[]): string[] {
  const cards = new Set(plays.map(p => p.card))
  if (plays.length !== 52 || cards.size !== 52 || !FULL_DECK.every(c => cards.has(c))) {
    return [`${plays.length} cards were played, ${cards.size} of them different, instead of all 52`]
  }
  const problems: string[] = []
  const taken = [0, 0, 0, 0]
  let spadesBroken = false
  let winner: number | null = null
  /** What this player still held, judged by what they played from here on. */
  const holds = (seat: number, from: number, test: (suit: Suit) => boolean) => plays.slice(from).some(p => p.seat === seat && test(suitOf(p.card)))
  for (let start = 0; start < 52; start += 4) {
    const trick = plays.slice(start, start + 4)
    const say = (text: string) => problems.push(`trick ${start / 4 + 1}: ${text}`)
    const led = suitOf(trick[0]!.card)
    if (trick.some((p, i) => p.seat !== (trick[0]!.seat + i) % 4)) say('played out of turn')
    if (winner !== null && trick[0]!.seat !== winner) say(`led by seat ${trick[0]!.seat}, but seat ${winner} won the one before`)
    if (led === 'S' && !spadesBroken && holds(trick[0]!.seat, start, s => s !== 'S')) say(`seat ${trick[0]!.seat} led a spade too early`)
    trick.forEach(({ seat, card }, i) => {
      if (suitOf(card) !== led && holds(seat, start + i + 1, s => s === led)) say(`seat ${seat} did not follow suit`)
    })
    const power = (card: Card) => (suitOf(card) === 'S' ? 100 : suitOf(card) === led ? 0 : -100) + rankOf(card)
    winner = trick.reduce((best, p) => (power(p.card) > power(best.card) ? p : best)).seat
    taken[winner]!++
    spadesBroken ||= trick.some(p => suitOf(p.card) === 'S')
  }
  if (taken.join(' ') !== logged.join(' ')) problems.push(`the cards give ${taken.join(' ')} tricks, but ${logged.join(' ')} were recorded`)
  return problems
}
