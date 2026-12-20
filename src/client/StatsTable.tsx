/**
 * @file A player's statistics as a table.
 */

import type { Stats } from '../shared/protocol.ts'

/** A percentage, or a dash when there is nothing to count. */
const percent = (part: number, whole: number) => (whole === 0 ? '–' : `${Math.round((100 * part) / whole)}%`)
/** "3 of 5", or a dash when there is nothing to count. */
const outOf = (part: number, whole: number) => (whole === 0 ? '–' : `${part} of ${whole}`)

/** Shows one player's statistics. */
export function StatsTable({ stats: s }: { stats: Stats }) {
  const rows: [string, string | number][] = [
    ['Games played', s.games],
    ['Games won', s.wins],
    ['Win rate', percent(s.wins, s.games)],
    ['Bids made', outOf(s.contractsMade, s.contracts)],
    ['Nil bids made', outOf(s.nilsMade, s.nils)],
    ['Blind nil bids made', outOf(s.blindNilsMade, s.blindNils)],
    ['Average bags per hand', s.hands === 0 ? '–' : (s.bags / s.hands).toFixed(1)],
    ['Best score', s.best ?? '–'],
    ['Worst score', s.worst ?? '–'],
  ]
  return (
    <table className="stats">
      <tbody>{rows.map(([label, value]) => <tr key={label}><th scope="row">{label}</th><td>{value}</td></tr>)}</tbody>
    </table>
  )
}
