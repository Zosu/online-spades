/**
 * @file The log audit: clean hands pass, and every kind of tampering is noticed.
 */

import { afterEach, beforeEach, expect, test } from 'vitest'
import { audit, parseLog } from '../../scripts/lib/audit.ts'
import { dealCards } from '../../src/shared/cards.ts'
import { applyToHand, legalCards, startHand } from '../../src/shared/hand.ts'
import type { GameAction, Seat } from '../../src/shared/hand.ts'
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts'
import { createLog } from '../../src/server/log.ts'
import { ann, clock, closeTable, logged, openTable, pass } from '../server/hubHarness.ts'
import { seeded } from '../server/playthrough.ts'

beforeEach(() => openTable(1))
afterEach(closeTable)

/** A hand played on a real server by one person and three bots, as the VM's log would show it. */
async function playedHand(): Promise<string[]> {
  for (const seat of [1, 2, 3] as const) await ann.do({ t: 'bot', seat, level: 'medium' })
  await ann.do({ t: 'start' })
  for (let i = 0; i < 200; i++) {
    const { hand } = await ann.latest()
    if (!hand) break
    const act = (action: GameAction) => ann.do({ t: 'act', handId: hand.handId, action })
    clock.time += 50
    if (hand.mustChoose) await act({ type: 'blind' })
    else if (hand.choosing.includes(0)) await act({ type: 'trade', card: hand.hands[0]![0]! })
    else if (hand.legal.length > 0) await act({ type: 'play', card: hand.legal[0]! })
    else await pass(1000)
  }
  const lines: string[] = []
  let at = Date.parse('2026-12-19T03:00:00Z')
  const write = createLog(line => lines.push(`${new Date(at += 1000).toISOString()} vm node[12]: ${line}`), () => at * 1000)
  for (const { event, ...fields } of logged) write(event, fields)
  return lines
}
/** The problems found in these log lines. */
const problems = (lines: string[]) => audit(parseLog(lines.join('\n'))).hands.flatMap(h => h.problems)
/** Whether a log line is about playing a card. */
const isPlay = (line: string) => line.includes('type=play')

test('a real hand with a trade is found to be clean', async () => {
  const { hands } = audit(parseLog((await playedHand()).join('\n')))
  expect(hands).toMatchObject([{ trades: 2, problems: [], notes: [] }])
})

test('tampering is noticed', async () => {
  const lines = await playedHand()
  const scored = lines.findIndex(l => l.includes('hand-scored'))
  expect(problems(lines.with(scored, lines[scored]!.replace(/scores="\S+/, 'scores="999')))).toEqual([expect.stringContaining('score should be')])
  expect(problems(lines.with(scored, lines[scored]!.replace(/tricks="[^"]+"/, 'tricks="13 0 0 0"'))).join()).toContain('the cards give')
  expect(problems(lines.toSpliced(lines.findIndex(isPlay), 1))).toEqual([expect.stringContaining('51 cards were played')])
  // The first two plays change places.
  const [a, b] = lines.flatMap((l, i) => (isPlay(l) ? [i] : []))
  expect(problems(lines.with(a!, lines[b!]!).with(b!, lines[a!]!)).join()).toContain('out of turn')
})

test('a log that starts partway says what it could not check', async () => {
  const lines = await playedHand()
  const [hand] = audit(parseLog(lines.slice(lines.findIndex(isPlay) + 5).join('\n'))).hands
  expect(hand!.problems).toEqual([])
  expect(hand!.notes).toHaveLength(2)
})

/** A log line as journalctl prints it. */
const line = (seconds: number, text: string) => `2026-12-19T03:00:${String(seconds).padStart(2, '0')}.000000+00:00 vm node[12]: ${text}`

/** A legal hand from an ordinary shuffled deal. The server above always deals each player a single suit. */
function shuffledHand(seed: number): string[] {
  const lines = ['table-created table=ABCDE player=Ann#1', 'command table=ABCDE seat=0 cmd=start']
  let hand = startHand(dealCards(seeded(seed)), 3, [false, false, false, false])
  const act = (action: GameAction) => {
    const details = Object.entries(action).map(([k, v]) => `${k}=${v}`).join(' ')
    lines.push(`command table=ABCDE seat=${hand.turn} cmd=act ${details}`)
    hand = applyToHand(hand, hand.turn as Seat, action, DEFAULT_SETTINGS)
  }
  while (hand.phase === 'bidding') act({ type: 'bid', tricks: 3 })
  while (hand.phase === 'playing') act({ type: 'play', card: legalCards(hand, hand.turn)[0]! })
  lines.push(`hand-scored table=ABCDE hand=1 bids="3 3 3 3" tricks="${hand.tricksTaken.join(' ')}" scores="0 0"`)
  return lines.map((text, i) => line(i % 60, text))
}
/** Only the problems with the cards. These hands have made-up scores. */
const cardProblems = (lines: string[]) => problems(lines).filter(p => !p.startsWith('the score should be'))

test('shuffled hands are found to be clean, and a card that should have followed suit is noticed', () => {
  for (let seed = 1; seed <= 20; seed++) expect(cardProblems(shuffledHand(seed)), `seed ${seed}`).toEqual([])
  const lines = shuffledHand(1)
  const plays = lines.flatMap((l, i) => (isPlay(l) ? [i] : []))
  const cardOf = (i: number) => /card=(\S+)/.exec(lines[i]!)![1]!
  const seatOf = (i: number) => /seat=(\d)/.exec(lines[i]!)![1]!
  // Swaps a card that followed suit with a later one, of another suit, from the same player.
  const [early, late] = plays.flatMap((i, n) => {
    const led = cardOf(plays[n - (n % 4)]!)[1]
    const later = plays.slice(n + 1).find(j => seatOf(j) === seatOf(i) && cardOf(j)[1] !== led)
    return n % 4 > 0 && cardOf(i)[1] === led && later !== undefined ? [[i, later] as const] : []
  })[0]!
  const swap = (i: number, j: number) => lines[i]!.replace(cardOf(i), cardOf(j))
  expect(cardProblems(lines.with(early, swap(early, late)).with(late, swap(late, early))).join()).toContain('did not follow suit')
})

test('a table whose settings were never changed needs no note', () => {
  const [known] = audit(parseLog(shuffledHand(1).join('\n'))).hands
  const [unknown] = audit(parseLog(shuffledHand(1).slice(1).join('\n'))).hands
  expect([known!.notes, unknown!.notes]).toEqual([[], [expect.stringContaining('usual ones were assumed')]])
})

test('pauses, drops and events worth a look are counted, and double taps are not', () => {
  const result = audit(parseLog([
    line(0, 'started url=http://127.0.0.1:3000 build=abc123 node=v24.0.0'),
    line(1, 'left table=ABCDE player=Ann#1 seat=0 code=1006 seconds=5'),
    line(6, 'paused table=ABCDE missing="0:disconnected 2:open"'),
    line(9, 'resumed table=ABCDE'),
    line(10, 'refused table=ABCDE cmd=act why=stale'),
    line(11, 'refused table=ABCDE cmd=act why=illegal-card'),
    line(12, 'client-error device="Some \\"odd\\" \\u{202e}thing" message="Script error." page=/'),
    'not a log line at all',
    line(13, 'Error: something from Node itself'),
    line(14, 'stopped signal=SIGTERM'),
  ].join('\n')))
  expect(result.drops).toBe(1)
  expect(result.pauses).toMatchObject([{ seconds: 3, missing: '0:disconnected 2:open' }])
  expect(result.restarts).toMatchObject([{ event: 'started', detail: 'abc123' }, { event: 'stopped', detail: 'SIGTERM' }])
  expect(result.warnings.map(w => w.event)).toEqual(['refused', 'client-error'])
})

test('mismatched trade counts are reported', async () => {
  const lines = await playedHand()
  const withoutTrade = lines.toSpliced(lines.findIndex(l => l.includes('type=trade')), 1)
  expect(problems(withoutTrade)).toEqual([expect.stringContaining('1 cards were traded, but 2 were expected')])
})
