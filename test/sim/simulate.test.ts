/**
 * @file The simulator itself, and a few games on every unit test run.
 */

import { expect, test, vi } from 'vitest'
import { BOT_LEVELS } from '../../src/shared/protocol.ts'
import { settingsSchema } from '../../src/shared/settings.ts'
import { mixedLevels, randomSettings, simulateGame } from './simulate.ts'

/** The parts of a result that depend only on the seed. */
const outcome = ({ winner, scores, hands }: ReturnType<typeof simulateGame>) => ({ winner, scores, hands })

test('the same seed gives the same game, and another seed a different one', () => {
  const game = (seed: number) => outcome(simulateGame({ seed, levels: ['easy', 'medium', 'hard', 'medium'] }))
  expect(game(1).winner).not.toBeNull()
  expect(game(1)).toEqual(game(1))
  expect(game(2)).not.toEqual(game(1))
})

test('random settings are always allowed', () => {
  for (let seed = 1; seed <= 500; seed++) expect(settingsSchema.safeParse(randomSettings(seed)).success).toBe(true)
})

test('20 games with random settings and levels break no rule', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { hands } = simulateGame({ seed, levels: mixedLevels(seed), settings: randomSettings(seed), maxHands: 30, someGoBlind: true })
    expect(hands.length).toBeGreaterThan(0)
  }
}, 15_000)

test.each(BOT_LEVELS)('%s bots finish a trade', level => {
  const { hands } = simulateGame({ seed: 3, levels: [level, level, level, level], maxHands: 10, someGoBlind: true })
  expect(hands.some(h => h.bids.some(b => b.blind))).toBe(true)
})

test('a broken strategy is reported with its seed', () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  const choose = () => { throw new Error('broken') }
  expect(() => simulateGame({ seed: 7, levels: ['easy', 'easy', 'easy', 'easy'], choose })).toThrow(/seed 7, hand 1/)
  errors.mockRestore()
})
