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
    blindNilDeficit: 200, blindNilTrade: true, spectatorView: 'all',
  }))

test.each([
  { target: 50 }, { target: 1050 }, { target: 500.5 }, { floor: -50 }, { floor: -1050 }, { floor: -200.5 },
  { bagLimit: 0 }, { bagLimit: 21 }, { bagLimit: 2.5 }, { bagPenalty: 9 }, { bagPenalty: 501 }, { bagPenalty: 50.5 },
  { nilValue: 501 }, { nilValue: -1 }, { nilValue: 50.5 }, { blindNilValue: 1001 }, { blindNilValue: -1 }, { blindNilValue: 50.5 },
  { spectatorView: 'none' }, { blindNilTrade: 'yes' }, { blindNilDeficit: 0 }, { blindNilDeficit: 1001 }, { blindNilDeficit: 150.5 }, { extra: 1 },
])('rejects %o', bad => expect(valid(bad)).toBe(false))

test.each([
  { target: 100 }, { target: 525 }, { target: 1000 }, { floor: -100 }, { floor: -125 }, { floor: -1000 },
  { bagLimit: null }, { bagLimit: 1 }, { bagLimit: 20 }, { bagPenalty: 10 }, { bagPenalty: 123 }, { bagPenalty: 500 },
  { nilValue: 0 }, { nilValue: 75 }, { nilValue: 500 }, { blindNilValue: 0 }, { blindNilValue: 255 }, { blindNilValue: 1000 },
  { blindNilDeficit: 1 }, { blindNilDeficit: 150 }, { blindNilDeficit: 1000 }, { blindNilDeficit: null }, { spectatorView: 'one' },
])('accepts %o', ok => expect(valid(ok)).toBe(true))

test('settings from a page opened before trading existed are accepted, with trading on', () => {
  const { blindNilTrade: _, ...older } = DEFAULT_SETTINGS
  expect(settingsSchema.parse(older)).toEqual(DEFAULT_SETTINGS)
})

test.each([[true, 100], [false, null]])('the older trailing setting (%s) keeps its meaning', (blindNilTrailingOnly, blindNilDeficit) => {
  const { blindNilDeficit: _, ...rest } = DEFAULT_SETTINGS
  expect(settingsSchema.parse({ ...rest, blindNilTrailingOnly })).toEqual({ ...DEFAULT_SETTINGS, blindNilDeficit })
})
