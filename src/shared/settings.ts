/**
 * @file The rules a host can change for a table, with their limits and defaults.
 *
 * To add a setting: add it to the schema and to DEFAULT_SETTINGS, show it in
 * `src/client/screens/SettingsForm.tsx`, and decide what it means for tables saved without it.
 */

import { z } from 'zod'

/** A whole number within limits. */
const whole = (min: number, max: number) => z.int().min(min).max(max)

/** Allowed ranges for numeric table settings. */
export const SETTING_LIMITS = {
  target: { min: 100, max: 1000 },
  floor: { min: -1000, max: -100 },
  bagLimit: { min: 1, max: 20 },
  bagPenalty: { min: 10, max: 500 },
  nilValue: { min: 0, max: 500 },
  blindNilValue: { min: 0, max: 1000 },
  blindNilDeficit: { min: 1, max: 1000 },
} as const

/** Settings from before the trailing choice had an amount said only whether blind nil needed a deficit, of 100. */
export function upgradeSettings(settings: unknown): unknown {
  if (!settings || typeof settings !== 'object' || !('blindNilTrailingOnly' in settings)) return settings
  const { blindNilTrailingOnly, ...rest } = settings
  return { blindNilDeficit: blindNilTrailingOnly ? 100 : null, ...rest }
}

/** Checks settings from a browser. Those in an older form are brought up to date first. */
export const settingsSchema = z.preprocess(upgradeSettings, z.strictObject({
  /** Score that wins the game. */
  target: whole(SETTING_LIMITS.target.min, SETTING_LIMITS.target.max),
  /** Score that loses the game, or null for none. */
  floor: whole(SETTING_LIMITS.floor.min, SETTING_LIMITS.floor.max).nullable(),
  /** Bags that trigger a penalty, or null for no penalty. */
  bagLimit: whole(SETTING_LIMITS.bagLimit.min, SETTING_LIMITS.bagLimit.max).nullable(),
  bagPenalty: whole(SETTING_LIMITS.bagPenalty.min, SETTING_LIMITS.bagPenalty.max),
  nilValue: whole(SETTING_LIMITS.nilValue.min, SETTING_LIMITS.nilValue.max),
  /** Whether a failed nil bidder's tricks also count towards their partner's bid. */
  failedNilCounts: z.boolean(),
  /** Whether partners' bids may total at most 13. */
  teamBidCap: z.boolean(),
  blindNil: z.boolean(),
  blindNilValue: whole(SETTING_LIMITS.blindNilValue.min, SETTING_LIMITS.blindNilValue.max),
  /** How far a team must trail to go blind nil, or null for anyone. */
  blindNilDeficit: whole(SETTING_LIMITS.blindNilDeficit.min, SETTING_LIMITS.blindNilDeficit.max).nullable(),
  /**
   * Whether a blind nil player and their partner trade a card. Tables saved before this existed lack it,
   * which counts as off. A page opened before then leaves it out when changing settings, which turns it on.
   */
  blindNilTrade: z.boolean().default(true),
  spectatorView: z.enum(['one', 'all']),
}))

export type Settings = z.infer<typeof settingsSchema>

/** What a new table starts with. */
export const DEFAULT_SETTINGS: Settings = {
  target: 500,
  floor: null,
  bagLimit: 10,
  bagPenalty: 100,
  nilValue: 100,
  failedNilCounts: false,
  teamBidCap: true,
  blindNil: true,
  blindNilValue: 200,
  blindNilDeficit: 200,
  blindNilTrade: true,
  spectatorView: 'one',
}
