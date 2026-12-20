/**
 * @file Drawing the faces of cards.
 *
 * Cards are drawn as SVG on a 100 by 140 canvas. Pips and corners are drawn here, while the jacks,
 * queens and kings are picture files in `art/cards`.
 */

import type { Card, Suit } from '../../shared/cards.ts'
import { rankOf, suitOf } from '../../shared/cards.ts'
import { cardName } from './cardName.ts'

// The suits and court figures are from the "White deck" by Nicu Buculei. See art/cards/LICENSE.md.

/** Each suit's outline, and what moves its centre to 0,0 and scales it to 19 by 25. */
const SUITS: Record<Suit, { d: string; place: string }> = {
  H: {
    d: 'm147.21 156.42c-2.54 0.01-5.33 0.48-8.41 1.53-33.62 19.53 11.7 51.04 30.84 78.09l0.56 0.14c21.03-29.57 61.07-62.11 30.47-78.23-24.23-8.25-30.71 19.2-30.93 20.19-0.2-0.87-5.15-21.81-22.53-21.72z',
    place: 'scale(.714 .737) translate(-20.5 -65.5) matrix(.31658 0 0 .41972 -33.0487 -16.8073)',
  },
  S: {
    d: 'm20.775 48.665c-4.925 7.825-20.035 21.149-10.463 25.263 5.811 1.894 8.576-1.983 9.747-4.549h0.235l-3.859 12.946 8.937-0.038s-3.85-12.445-3.859-12.921h0.094c0.946 2.097 4.536 6.439 8.484 4.785 11.546-4.635-5.455-17.824-9.316-25.486z',
    place: 'scale(.714 .737) translate(-20.5 -65.5)',
  },
  D: {
    d: 'm20.41 48.665c-4.126 8.245-7.135 12.498-13.34 17.04 5.872 4.487 10.013 9.124 13.46 16.62 3.079-7.121 6.847-12.43 13.39-16.843-6.582-3.349-10.393-8.654-13.51-16.817z',
    place: 'scale(.714 .737) translate(-20.5 -65.5)',
  },
  C: {
    d: 'm20.527 48.665c-2.666 0-4.83 3.264-4.83 7.286 0 3.426 4.392 9.191 4.222 11.929-1.41 0.783-5.767-6.437-8.019-6.437-2.6665 0-4.83 3.263-4.83 7.285 0 4.023 2.1635 7.286 4.83 7.286 2.312 0 6.276-7.214 8.019-6.563l-2.929 12.874 7.024-0.042s-3.077-12.481-3.081-12.776h0.055v0.014c1.707-0.64 5.806 6.632 8.102 6.632 2.667 0 4.83-3.263 4.83-7.286 0-4.022-2.163-7.285-4.83-7.285-2.242 0-6.308 7.1-8.093 6.368 0.025-2.806 4.36-8.577 4.36-11.999 0-4.022-2.163-7.286-4.83-7.286z',
    place: 'scale(.714 .737) translate(-20.5 -65.5)',
  },
}
/** A suit's shape, centred on 0,0. It takes the color of whatever it is drawn in. */
export const SuitShape = ({ suit }: { suit: Suit }) => <path d={SUITS[suit].d} transform={SUITS[suit].place} />

/** The color of each suit. */
const COLORS: Record<Suit, string> = { S: '#000', C: '#000', H: '#f00', D: '#f00' }
/** Letters for the ranks that have one. */
const LETTERS: Record<number, string> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }

/** Columns for the pips, between the two large corners. */
const [L, M, R] = [38, 50, 62]
/** Where the pips go for each number card. */
const PIPS: Record<number, [x: number, y: number][]> = {
  2: [[M, 34], [M, 106]],
  3: [[M, 34], [M, 70], [M, 106]],
  4: [[L, 34], [R, 34], [L, 106], [R, 106]],
  5: [[L, 34], [R, 34], [M, 70], [L, 106], [R, 106]],
  6: [[L, 34], [R, 34], [L, 70], [R, 70], [L, 106], [R, 106]],
  7: [[L, 34], [R, 34], [M, 52], [L, 70], [R, 70], [L, 106], [R, 106]],
  8: [[L, 34], [R, 34], [M, 52], [L, 70], [R, 70], [M, 88], [L, 106], [R, 106]],
  9: [[L, 34], [R, 34], [L, 58], [R, 58], [M, 70], [L, 82], [R, 82], [L, 106], [R, 106]],
  10: [[L, 34], [R, 34], [M, 46], [L, 58], [R, 58], [L, 82], [R, 82], [M, 94], [L, 106], [R, 106]],
}

/** The addresses of the picture files. */
const COURTS = import.meta.glob<string>('../art/cards/*.svg', { eager: true, query: '?url', import: 'default' })
/** The address of the picture for a jack, queen or king. */
const courtOf = (card: Card) => COURTS[`../art/cards/${card}.svg`]
/** Where each rank's figure goes. */
const COURT_BOX: Record<number, { x: number; y: number; width: number; height: number }> = {
  11: { x: 33.8, y: 40.7, width: 35, height: 61.7 },
  12: { x: 29.3, y: 28.6, width: 43.9, height: 73.4 },
  13: { x: 32.9, y: 36.3, width: 34.3, height: 66.1 },
}

/** Fetches the court cards early, so that none appears without its figure. */
export function preloadCourts(): void {
  for (const url of Object.values(COURTS)) new Image().src = url
}

/** One card, face up. Decorative when `label` is false because something around it names it. */
export function CardFace({ card, label = true }: { card: Card; label?: boolean }) {
  const suit = suitOf(card)
  const rank = rankOf(card)
  /** One suit shape. Those on the lower half are upside down, as on real cards. */
  const pip = (x: number, y: number, scale: number) => (
    <g key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${scale} ${y > 70 ? -scale : scale})`}>
      <SuitShape suit={suit} />
    </g>
  )
  const corner = (
    <>
      <text x="16" y="32" textAnchor="middle" {...(rank === 10 && { textLength: 28, lengthAdjust: 'spacingAndGlyphs' })} className="card-rank">{LETTERS[rank] ?? rank}</text>
      {pip(16, 48.5, 1)}
    </>
  )
  return (
    <svg className="card-face" viewBox="0 0 100 140" {...(label ? { role: 'img', 'aria-label': cardName(card) } : { 'aria-hidden': true })}>
      <rect x="1" y="1" width="98" height="138" rx="9" fill="#fff" stroke="#8b8b8b" strokeWidth="2" />
      {COURT_BOX[rank] && <image href={courtOf(card)} {...COURT_BOX[rank]} />}
      <g fill={COLORS[suit]}>
        {corner}
        {/* The same again upside down, so a card partly covered by another can still be read. */}
        <g transform="rotate(180 50 70)">{corner}</g>
        {rank === 14 ? pip(M, 70, 2.2) : PIPS[rank]?.map(([x, y]) => pip(x, y, 0.56))}
      </g>
    </svg>
  )
}
