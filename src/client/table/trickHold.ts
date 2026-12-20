/**
 * @file Keeping a finished trick on screen for a moment, so that people can see the last card.
 */

import { useLayoutEffect, useState } from 'react'
import type { TableView } from '../../shared/protocol.ts'

type LastTrick = TableView['lastTrick']

/** The trick that has just finished, if the new view shows one the previous view did not. */
export function heldTrick(prev: TableView | null, next: TableView): LastTrick {
  if (!prev || !next.lastTrick) return null
  return JSON.stringify(prev.lastTrick) === JSON.stringify(next.lastTrick) ? null : next.lastTrick
}

/** The trick being kept, if any. */
export interface Held {
  trick: LastTrick
  /** Set when you have already played again, so the trick is collected at once. */
  hurry: boolean
}
/** No trick is being kept. */
const NOTHING: Held = { trick: null, hurry: false }

/** Keeps a finished trick on screen for a moment. Only the picture waits; play carries on. */
export function useHeldTrick(view: TableView, holdMs: number, moveMs: number): Held {
  const [previous, setPrevious] = useState(view)
  const [held, setHeld] = useState(NOTHING)
  // Decided while rendering, not in an effect: an effect would first remove the cards, then add them back and replay their animation.
  if (view !== previous) {
    const finished = heldTrick(previous, view)
    setPrevious(view)
    if (finished) setHeld({ trick: finished, hurry: false })
    // Your own next card should appear at once.
    else if (held.trick && !held.hurry && view.hand?.trick.plays.some(p => p.seat === view.you.seat)) setHeld({ ...held, hurry: true })
  }
  useLayoutEffect(() => {
    if (!held.trick) return
    const timer = setTimeout(() => setHeld(NOTHING), held.hurry ? moveMs : holdMs)
    return () => clearTimeout(timer)
  }, [held, holdMs, moveMs])
  return held
}
