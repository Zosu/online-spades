/**
 * @file The rules a host can change for a table, with their limits and defaults.
 *
 * To add a setting: add it to the schema and to DEFAULT_SETTINGS, show it in
 * `src/client/screens/SettingsForm.tsx`, and decide what it means for tables saved without it.
 */

import { z } from 'zod'

/** A whole number within limits, in steps. */
const points = (min: number, max: number, step: number) => z.int().min(min).max(max).multipleOf(step)

/** Settings from before the trailing choice had an amount said only whether blind nil needed a deficit, of 100. */
export function upgradeSettings(settings: unknown): unknown {
  if (!settings || typeof settings !== 'object' || !('blindNilTrailingOnly' in settings)) return settings
  const { blindNilTrailingOnly, ...rest } = settings
  return { blindNilDeficit: blindNilTrailingOnly ? 100 : null, ...rest }
}

/** Checks settings from a browser. Those in an older form are brought up to date first. */
export const settingsSchema = z.preprocess(upgradeSettings, z.strictObject({
  /** Score that wins the game. */
  target: points(100, 1000, 50),
  /** Score that loses the game, or null for none. */
  floor: points(-1000, -100, 50).nullable(),
  /** Bags that trigger a penalty, or null for no penalty. */
  bagLimit: points(1, 20, 1).nullable(),
  bagPenalty: points(10, 500, 10),
  nilValue: points(0, 500, 10),
  /** Whether a failed nil bidder's tricks also count towards their partner's bid. */
  failedNilCounts: z.boolean(),
  /** Whether partners' bids may total at most 13. */
  teamBidCap: z.boolean(),
  blindNil: z.boolean(),
  blindNilValue: points(0, 1000, 10),
  /** How far a team must trail to go blind nil, or null for anyone. */
  blindNilDeficit: z.union([z.literal(100), z.literal(200), z.null()]),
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
