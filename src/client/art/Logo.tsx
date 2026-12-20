/**
 * @file The site's name as a drawing.
 */

/** The outline of a spade, around 0,0. */
const SPADE = 'M0-13C5-6 12-2 12 4c0 6-8 8-10.5 3 .5 3 1.5 5 3.5 6h-10c2-1 3-3 3.5-6C-4 12-12 10-12 4-12-2-5-6 0-13z'

/** An original wordmark: the name between two spades. */
export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 240 44" role="img" aria-label="Spades">
      <path d={SPADE} transform="translate(18 22)" />
      <text x="120" y="35" textAnchor="middle" textLength="166" lengthAdjust="spacingAndGlyphs">SPADES</text>
      <path d={SPADE} transform="translate(222 22)" />
    </svg>
  )
}
