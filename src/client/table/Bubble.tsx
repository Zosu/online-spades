/**
 * @file Speech bubbles and spectators' messages at the table.
 */

import { useEffect, useState } from 'react'
import { EMOJI } from '../../shared/phrases.ts'

/** How long the words take to fade. */
const FADE_MS = 400

/** Words that appear at once, and fade away when they are taken back. */
export function Bubble({ text, className = '' }: { text: string | null; className?: string }) {
  const [shown, setShown] = useState(text)
  if (text !== null && text !== shown) setShown(text)
  const leaving = text === null
  useEffect(() => {
    if (!leaving) return
    // A timer, because the animation never ends when animations are off.
    const timer = setTimeout(() => setShown(null), FADE_MS)
    return () => clearTimeout(timer)
  }, [leaving])
  if (shown === null) return null
  const classes = [className, EMOJI.includes(shown) && 'big', leaving && 'leaving'].filter(Boolean).join(' ')
  return <p className={classes} style={leaving ? { animationDuration: `${FADE_MS}ms` } : undefined} aria-hidden={leaving || undefined}>{shown}</p>
}
