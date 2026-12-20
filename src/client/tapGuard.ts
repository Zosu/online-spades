/**
 * @file Protection against double taps.
 */

import { useCallback, useEffect, useRef, useState } from 'react'

/** How long buttons ignore taps after an action, so a double tap can't also press whatever appears next. */
export const tapGuard = { ms: 400 }

/** Returns whether taps should be ignored now, and a function to call after each action. */
export function useTapGuard(): [guarded: boolean, guard: () => void] {
  const [guarded, setGuarded] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const guard = useCallback(() => {
    if (tapGuard.ms === 0) return
    clearTimeout(timer.current)
    setGuarded(true)
    timer.current = setTimeout(() => setGuarded(false), tapGuard.ms)
  }, [])
  return [guarded, guard]
}
