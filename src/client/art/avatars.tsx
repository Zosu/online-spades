/**
 * @file Drawings of players' faces.
 *
 * Every part is drawn on the same 100 by 120 canvas, so that any combination fits together. Which parts
 * exist is decided in `src/shared/face.ts`.
 */

import type { ReactNode } from 'react'
import type { CharacterId, Face, PartValue, PersonFace } from '../../shared/face.ts'

/** The color of outlines. */
const INK = '#221a17'
/** Centres of the circles that make up curly hair. */
const CURLS: [number, number][] = [[24, 48], [30, 35], [43, 28], [57, 28], [70, 35], [76, 48], [50, 37], [37, 41], [63, 41]]

/** Hair drawn behind the head. */
const BACK: Partial<Record<PartValue<'hair'>, ReactNode>> = {
  long: <path d="M18 60C14 22 86 22 82 60v46q-8 6-16 0H34q-8 6-16 0z" />,
  bob: <path d="M16 58C14 20 86 20 84 58c2 14 2 24-4 34H20c-6-10-6-20-4-34z" />,
  bun: <circle cx="50" cy="20" r="14" />,
  braids: <path d="M22 50C8 60 22 72 12 84s6 16 8 24l8-2c-4-10 4-12 0-24zM78 50c14 10 0 22 10 34s-6 16-8 24l-8-2c4-10-4-12 0-24z" />,
  waves: <path d="M18 56C10 20 90 20 82 56c8 8 0 14 4 22s-4 14-10 12H24c-6 2-14-4-10-12s-4-14 4-22z" />,
  afro: <path d="M50 10c12-4 22 2 26 8 10 2 16 12 14 20 6 8 4 20-4 26 0 8-8 12-14 10H28c-6 2-14-2-14-10-8-6-10-18-4-26-2-8 4-18 14-20 4-6 14-12 26-8z" />,
  pigtails: <path d="M22 46C4 34-2 56 8 68c-4 8 2 14 8 12 6-8 10-20 6-34zM78 46c18-12 24 10 14 22 4 8-2 14-8 12-6-8-10-20-6-34z" />,
}

/** Hair drawn over the head. */
const FRONT: Record<PartValue<'hair'>, ReactNode> = {
  short: <path d="M20 58C16 24 84 22 80 58 74 46 66 42 60 40 46 46 30 44 20 58z" />,
  sides: <path d="M20 66c-6-14-2-26 6-30-2 10 0 18-2 28zM80 66c6-14 2-26-6-30 2 10 0 18 2 28z" />,
  long: <path d="M20 62C20 30 48 28 50 34 52 28 80 30 80 62 76 48 62 44 50 38 38 44 24 48 20 62z" />,
  curly: <>{CURLS.map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="10" />)}</>,
  bun: <path d="M20 60C18 26 82 26 80 60 72 40 28 40 20 60z" />,
  spiky: <path d="M20 58l-4-18 12 4-2-16 14 8 4-16 10 12 10-10 2 14 14-4-4 14 10 0-6 14C70 46 32 46 20 58z" />,
  bob: <path d="M20 60C20 26 80 26 80 60c-4-10-8-14-12-16H30c-4 4-8 8-10 16z" />,
  wrap: <path d="M18 54C14 14 86 14 82 54 66 42 34 42 18 54zM76 30c10-8 18 0 12 10z" />,
  flat: <path d="M20 56l2-28q28-10 56 0l2 28c-6-10-10-14-14-14H34c-4 0-10 6-14 14z" />,
  waves: <path d="M20 62C16 28 60 20 78 44 64 36 60 50 44 44 34 42 24 48 20 62z" />,
  braids: <path d="M20 60C16 24 84 24 80 60 74 44 62 38 50 38S26 44 20 60z" />,
  parted: <path d="M20 60C14 26 60 20 66 32c12 0 16 14 14 28-4-12-10-18-18-22C50 46 30 44 20 60z" />,
  mohawk: <path d="M40 46C36 30 38 14 44 8l4 6 4-8 4 9 5-5c2 12 2 26-1 36q-10-5-20 0z" />,
  afro: <path d="M20 58C18 30 82 30 80 58c-6-8-10-12-16-13-8-5-20-5-28 0-6 1-10 5-16 13z" />,
  pigtails: <path d="M20 60C16 26 48 24 50 36 52 24 84 26 80 60 76 46 62 44 50 36 38 44 24 46 20 60z" />,
  bald: null,
}

const BEARDS: Record<PartValue<'beard'>, ReactNode> = {
  none: null,
  stubble: <path d="M22 76C26 106 74 106 78 76 70 88 62 80 50 80S30 88 22 76z" opacity="0.3" stroke="none" />,
  full: <path d="M21 70C24 112 76 112 79 70 72 84 64 78 50 78S28 84 21 70z" />,
  long: <path d="M21 70c0 24 8 34 14 40l5 8 5-4 5 6 5-6 5 4 5-8c6-6 14-16 14-40-7 14-15 8-29 8s-22 6-29-8z" />,
  moustache: <path d="M50 78c-6-5-16-3-20 4 8 2 14 3 20-1 6 4 12 3 20 1-4-7-14-9-20-4z" />,
  handlebar: <path d="M50 78c-7-4-14-1-18 4-4 3-8 1-7-4-5 5-1 12 6 10 8-1 13-4 19-7 6 3 11 6 19 7 7 2 11-5 6-10 1 5-3 7-7 4-4-5-11-8-18-4z" />,
  soul: <path d="M46 95h8l-4 8z" />,
  goatee: <path d="M40 94c2 14 18 14 20 0-6-3-14-3-20 0z" />,
  sideburns: <path d="M20 56c0 14 2 24 8 32 3-6 2-12-2-18zM80 56c0 14-2 24-8 32-3-6-2-12 2-18z" />,
}

const GRIN = 'M37 84q13 4 26 0-3 14-13 14T37 84z'
const MOUTHS: Record<PartValue<'mouth'>, ReactNode> = {
  normal: <path d="M38 86q12 9 24 0" />,
  small: <path d="M43 87q7 4 14 0" />,
  open: <path d={GRIN} fill="#fff" />,
  smirk: <path d="M41 88q12 4 20-4l2 3" />,
  flat: <path d="M41 88h18" />,
  frown: <path d="M39 92q11-9 22 0" />,
  surprised: <ellipse cx="50" cy="90" rx="5" ry="7" fill="#5d1a1a" />,
  whistle: <><circle cx="53" cy="89" r="3" fill="#5d1a1a" /><path d="M62 86l5-2M62 91h5" /></>,
  tongue: <><path d="M45 89v7q5 6 10 0v-7z" fill="#e8697b" /><path d="M38 86q12 9 24 0M50 91v5" /></>,
  lips: <><path d="M38 87q7-6 12-3 5-3 12 3-12 11-24 0z" fill="#cf2436" /><path d="M39 87q11 3 22 0" /></>,
  gap: <><path d={GRIN} fill="#fff" /><path d="M48.5 85.5h3V91h-3z" fill={INK} /></>,
  gritted: <><rect x="38" y="83" width="24" height="10" rx="4" fill="#fff" /><path d="M38 88h24M44 83v10M50 83v10M56 83v10" strokeWidth="1.2" /></>,
}

/** A plain eye at this distance from the left. */
const eye = (x: number) => <circle key={x} cx={x} cy="64" r="3.2" fill={INK} stroke="none" />
const DOTS = <>{eye(38)}{eye(62)}</>
const EYES: Partial<Record<PartValue<'eyes'>, ReactNode>> = {
  wide: <><circle cx="38" cy="63" r="7.5" fill="#fff" /><circle cx="62" cy="63" r="7.5" fill="#fff" />{DOTS}</>,
  happy: <path d="M32 66q6-9 12 0M56 66q6-9 12 0" />,
  sleepy: <>{DOTS}<path d="M31 62h14M55 62h14" strokeWidth="3" /></>,
  wink: <>{eye(38)}<path d="M55 65q7-6 14 0" /></>,
  lashes: <>{DOTS}<path d="M32 61q6-6 12 0M56 61q6-6 12 0M32 61l-4-3M35 58l-3-4M68 61l4-3M65 58l3-4" /></>,
  raised: <>{DOTS}<path d="M31 53q7-7 14-1M55 52q7-6 14 1" strokeWidth="3" /></>,
  stern: <>{DOTS}<path d="M31 52l14 6M69 52l-14 6" strokeWidth="3" /></>,
  sunglasses: null,
  patch: eye(38),
}

/** Worn over the hair. */
const EYEWEAR: Partial<Record<PartValue<'eyes'>, ReactNode>> = {
  round: <g fill="#fff3"><circle cx="38" cy="64" r="10" /><circle cx="62" cy="64" r="10" /><path d="M48 63h4M28 62l-8-2M72 62l8-2" /></g>,
  square: <g fill="#fff3"><rect x="27" y="56" width="20" height="16" rx="3" /><rect x="53" y="56" width="20" height="16" rx="3" /><path d="M47 62h6M27 62l-7-2M73 62l7-2" /></g>,
  cateye: <g fill="#fff3" stroke="#a3123f" strokeWidth="3"><path d="M24 54l24 5c0 9-4 13-10 13s-11-5-14-18zM76 54l-24 5c0 9 4 13 10 13s11-5 14-18z" /><path d="M48 61q2-2 4 0" /></g>,
  sunglasses: <g fill="#15151a"><path d="M26 57h22v6q-1 10-11 10T26 63zM52 57h22v6q-1 10-11 10T52 63z" /><path d="M48 59h4M26 59l-6-1M74 59l6-1" /><path d="M31 61l5 6M57 61l5 6" stroke="#fff8" /></g>,
  patch: <g fill="#15151a"><path d="M19 46l62 18" strokeWidth="3" /><path d="M52 56h20q1 17-10 17T52 56z" /></g>,
  monocle: <g fill="#fff4"><circle cx="62" cy="64" r="10" stroke="#b98a1d" strokeWidth="3" /><path d="M71 69q8 14 4 32" fill="none" stroke="#b98a1d" strokeWidth="1.5" /></g>,
}

/** A face built from parts, drawn from back to front. */
function Person({ face }: { face: PersonFace }) {
  const covered = face.beard === 'full' || face.beard === 'long'
  return (
    <>
      <g fill={face.hairColor}>{BACK[face.hair]}</g>
      <g fill={face.skin}>
        <ellipse cx="19" cy="70" rx="6" ry="9" />
        <ellipse cx="81" cy="70" rx="6" ry="9" />
        <path d="M20 62C20 32 80 32 80 62 80 92 66 110 50 110S20 92 20 62z" />
      </g>
      <g fill={face.hairColor}>{BEARDS[face.beard]}</g>
      {covered && <ellipse cx="50" cy="89" rx="15" ry="8" fill={face.skin} stroke="none" />}
      <g fill="none">{MOUTHS[face.mouth]}<path d="M50 68q-5 8 1 9" />{face.eyes in EYES ? EYES[face.eyes] : DOTS}</g>
      <g fill={face.hairColor}>{FRONT[face.hair]}</g>
      {EYEWEAR[face.eyes]}
    </>
  )
}

const CHARACTER_ART: Record<CharacterId, ReactNode> = {
  dog: (
    <>
      <path d="M50 34c22 0 30 14 30 32 0 26-14 44-30 44S20 92 20 66c0-18 8-32 30-32z" fill="#d9a15f" />
      <path d="M26 40C8 38 4 66 12 84c8 4 14-6 16-20zM74 40c18-2 22 26 14 44-8 4-14-6-16-20z" fill="#8a5a2c" />
      <ellipse cx="50" cy="84" rx="18" ry="15" fill="#f7e6cf" />
      <path d="M41 74q9-5 18 0-2 9-9 9t-9-9z" fill={INK} />
      <path d="M46 93v8q4 5 8 0v-8z" fill="#e8697b" />
      <path d="M50 83v7M38 90q6 6 12 0 6 6 12 0" fill="none" />
      {DOTS}
    </>
  ),
  cat: (
    <>
      <path d="M22 60l-4-34 20 13q12-4 24 0l20-13-4 34c6 28-10 48-28 48S16 88 22 60z" fill="#8f949e" />
      <path d="M23 44l-1-11 9 7zM77 44l1-11-9 7z" fill="#f0a9b8" />
      <path d="M50 38v12M42 40l2 9M58 40l-2 9" fill="none" />
      <g fill="#b9d84a"><ellipse cx="37" cy="66" rx="7" ry="8" /><ellipse cx="63" cy="66" rx="7" ry="8" /></g>
      <path d="M37 60v12M63 60v12" strokeWidth="3" />
      <path d="M46 79h8l-4 5z" fill="#f0a9b8" />
      <path d="M50 84v4M40 89q5 5 10-1 5 6 10 1M30 82l-18-4M30 87H11M70 82l18-4M70 87h19" fill="none" />
    </>
  ),
  bear: (
    <>
      <g fill="#7a4b2a"><circle cx="22" cy="42" r="13" /><circle cx="78" cy="42" r="13" /></g>
      <g fill="#c99a6b"><circle cx="22" cy="42" r="6" /><circle cx="78" cy="42" r="6" /></g>
      <path d="M50 34c22 0 32 14 32 34 0 24-14 42-32 42S18 92 18 68c0-20 10-34 32-34z" fill="#7a4b2a" />
      <ellipse cx="50" cy="87" rx="17" ry="14" fill="#e2bd92" />
      <ellipse cx="50" cy="80" rx="7" ry="5" fill={INK} />
      <path d="M50 85v5M42 92q8 6 16 0" fill="none" />
      {DOTS}
    </>
  ),
  robot: (
    <>
      <path d="M50 36V20" strokeWidth="4" />
      <circle cx="50" cy="16" r="6" fill="#e2323f" />
      <path d="M10 60h10v22H10zM80 60h10v22H80z" fill="#6d7885" />
      <rect x="20" y="36" width="60" height="72" rx="12" fill="#b6c2cf" />
      <rect x="28" y="52" width="44" height="22" rx="9" fill="#1d2733" />
      <g fill="#5ff0ff" stroke="none"><circle cx="39" cy="63" r="5" /><circle cx="61" cy="63" r="5" /></g>
      <rect x="34" y="84" width="32" height="12" rx="3" fill="#fff" />
      <path d="M42 84v12M50 84v12M58 84v12" fill="none" />
    </>
  ),
}

/** A face, wearing the dealer's hat when `dealer` is set. Hidden from screen readers. */
export function Avatar({ face, dealer = false }: { face: Face; dealer?: boolean }) {
  return (
    <svg className="avatar" viewBox="0 0 100 120" aria-hidden="true" stroke={INK} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {face.kind === 'person' ? <Person face={face} /> : CHARACTER_ART[face.id]}
      {dealer && (
        <g>
          <path d="M26 34L24 4q26-8 52 0l-2 30z" fill="#2f2a2a" />
          <path d="M26 33l-1-15q25-5 50 0l-1 15z" fill="#a51d2a" />
          <path d="M8 36q42-14 84 0-2 8-10 6-32-10-64 0-8 2-10-6z" fill="#2f2a2a" />
          <text x="50" y="29" textAnchor="middle" fontSize="10.5" fontWeight="bold" fill="#fff" stroke="none">DEALER</text>
        </g>
      )}
    </svg>
  )
}
