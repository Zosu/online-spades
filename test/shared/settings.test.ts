/**
 * @file Default settings, their limits, and older forms.
 */

import { expect, test } from 'vitest'
import { DEFAULT_SETTINGS, settingsSchema } from '../../src/shared/settings.ts'

/** Whether the usual settings are accepted with this change. */
const valid = (change: object) => settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...change }).success

test('defaults match the requirements', () =>
  expect(DEFAULT_SETTINGS).toEqual({
    target: 500, floor: null, bagLimit: 10, bagPenalty: 100, nilValue: 100,
    failedNilCounts: false, teamBidCap: true, blindNil: true, blindNilValue: 200,
    blindNilDeficit: 200, blindNilTrade: true, spectatorView: 'one',
  }))

test.each([
  { target: 525 }, { target: 50 }, { target: 1050 }, { floor: -50 }, { floor: -125 }, { floor: -1050 },
  { bagLimit: 0 }, { bagLimit: 21 }, { bagLimit: 2.5 }, { bagPenalty: 0 }, { bagPenalty: 510 },
  { nilValue: 505 }, { nilValue: -10 }, { blindNilValue: 1010 }, { spectatorView: 'none' }, { blindNilTrade: 'yes' }, { blindNilDeficit: 150 }, { blindNilDeficit: 0 }, { extra: 1 },
])('rejects %o', bad => expect(valid(bad)).toBe(false))

test.each([
  { target: 100 }, { target: 1000 }, { floor: -100 }, { floor: -1000 }, { bagLimit: null }, { bagLimit: 20 },
  { bagPenalty: 10 }, { nilValue: 0 }, { blindNilValue: 1000 }, { blindNilDeficit: 100 }, { blindNilDeficit: null }, { spectatorView: 'all' },
])('accepts %o', ok => expect(valid(ok)).toBe(true))

test('settings from a page opened before trading existed are accepted, with trading on', () => {
  const { blindNilTrade: _, ...older } = DEFAULT_SETTINGS
  expect(settingsSchema.parse(older)).toEqual(DEFAULT_SETTINGS)
})

test.each([[true, 100], [false, null]])('the older trailing setting (%s) keeps its meaning', (blindNilTrailingOnly, blindNilDeficit) => {
  const { blindNilDeficit: _, ...rest } = DEFAULT_SETTINGS
  expect(settingsSchema.parse({ ...rest, blindNilTrailingOnly })).toEqual({ ...DEFAULT_SETTINGS, blindNilDeficit })
})
