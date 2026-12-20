/**
 * @file The big spade that appears when spades are broken.
 */

import { useState } from 'react'
import { SuitShape } from './CardFace.tsx'

/** A big spade that fades away when spades are broken. Joining a hand where they already are shows nothing. */
export function BigSpade({ handId, broken }: { handId: string | null; broken: boolean }) {
  const [seen, setSeen] = useState({ handId, broken })
  const [shownIn, setShownIn] = useState<string | null>(null)
  if (seen.handId !== handId || seen.broken !== broken) {
    if (broken && seen.handId === handId) setShownIn(handId)
    setSeen({ handId, broken })
  }
  const shown = handId !== null && shownIn === handId
  return (
    <>
      {shown && <svg key={handId} className="big-spade" viewBox="-11 -14 22 28" aria-hidden="true"><SuitShape suit="S" /></svg>}
      <p className="unseen" aria-live="polite">{shown ? 'Spades are broken.' : ''}</p>
    </>
  )
}
