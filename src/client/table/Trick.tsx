/**
 * @file The cards in the middle of the table, and the animation that gives a finished trick to its winner.
 *
 * The journey uses the Web Animations API with fixed positions, not CSS variables. Chrome could keep an
 * earlier trick's variables and send the cards to the wrong player. Positions read from the page looked
 * right even then, so after changing this, film a hand with `node scripts/shots.ts --film` and watch it.
 */

import { useLayoutEffect, useRef } from 'react'
import type { Play, Seat } from '../../shared/hand.ts'
import type { TableView } from '../../shared/protocol.ts'
import { CardFace } from './CardFace.tsx'
import type { Place } from './layout.ts'
import { placeOf } from './layout.ts'
import type { Held } from './trickHold.ts'

/** The cards in the middle. A finished trick has its own layer, so new cards can be played while it is collected. */
export function Tricks({ view, held: { trick: held, hurry }, viewpoint, ...timing }: Timing & { view: TableView; held: Held; viewpoint: Seat }) {
  const current = view.hand?.trick.plays ?? []
  // The first card identifies a trick, so its cards stay the same elements when it is finished.
  const layer = (plays: readonly Play[], winner: Place | null) =>
    <Trick key={plays[0]?.card ?? 'empty'} plays={plays} winner={winner} hurry={hurry} viewpoint={viewpoint} {...timing} />
  return (
    <section className="tricks" aria-label="Current trick">
      {held && layer(held.plays, placeOf(held.winner, viewpoint))}
      {(!held || hurry) && layer(current, null)}
    </section>
  )
}

/** Milliseconds for the whole pause, including the journey, and for the journey alone. */
interface Timing { holdMs: number; moveMs: number }

/**
 * One trick. `winner` is set once it is finished, which starts its journey.
 *
 * @param hurry Whether to skip the rest of the pause.
 */
function Trick({ plays, winner, hurry, viewpoint, holdMs, moveMs }: Timing & {
  plays: readonly Play[]; winner: Place | null; hurry: boolean; viewpoint: Seat
}) {
  const ref = useRef<HTMLDivElement>(null)
  const flight = useRef<Animation | null>(null)
  // Where the winner is depends on the screen, so it is measured.
  useLayoutEffect(() => {
    if (!winner) return
    const aim = () => {
      const middle = (e: Element) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] as const }
      // The area itself never moves, unlike the trick.
      const area = ref.current!.parentElement!
      const [x, y] = middle(area)
      const [toX, toY] = middle(area.parentElement!.querySelector(`.at-${winner} .face`)!)
      const to: Keyframe[] = [{ translate: '0px 0px', scale: 1, opacity: 1 }, { translate: `${toX - x}px ${toY - y}px`, scale: 0.3, opacity: 0 }]
      const before = flight.current
      // Given its target when it starts, so it can never use an earlier trick's.
      flight.current = ref.current!.animate(to, { delay: holdMs - moveMs, duration: moveMs, easing: 'ease-in', fill: 'forwards' })
      if (before) {
        flight.current.currentTime = before.currentTime
        before.cancel()
      }
    }
    // With reduced motion, or in a browser without animations, the trick simply disappears after the pause.
    if (!ref.current!.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    aim()
    window.addEventListener('resize', aim)
    return () => {
      window.removeEventListener('resize', aim)
      flight.current?.cancel()
      flight.current = null
    }
  }, [winner, holdMs, moveMs])
  useLayoutEffect(() => {
    if (!winner || !hurry) return
    // Skip the rest of the pause, but not the journey to the winner.
    const delay = holdMs - moveMs
    if (flight.current && Number(flight.current.currentTime ?? 0) < delay) flight.current.currentTime = delay
  }, [winner, hurry, holdMs, moveMs])
  return (
    <div ref={ref} className={winner ? 'trick collect' : 'trick'}>
      {plays.map(p => <div key={p.card} className={`card from-${placeOf(p.seat, viewpoint)}`}><CardFace card={p.card} /></div>)}
    </div>
  )
}
