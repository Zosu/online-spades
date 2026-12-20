/**
 * @file Where each seat appears on the screen. Players always see themselves at the bottom.
 */

import type { Seat } from '../../shared/hand.ts'
import type { TableView } from '../../shared/protocol.ts'

/** A side of the table on the screen. */
export type Place = 'bottom' | 'left' | 'top' | 'right'
const PLACES: readonly Place[] = ['bottom', 'left', 'top', 'right']

/** Where a seat appears on screen. The next player clockwise is always on the left. */
export const placeOf = (seat: Seat, viewpoint: Seat): Place => PLACES[(seat - viewpoint + 4) % 4]!

/** The seat shown at the bottom: your own, or the one you are watching. */
export function viewpointOf({ you }: TableView): Seat {
  if (you.seat !== null) return you.seat
  return typeof you.watching === 'number' ? you.watching : 0
}
