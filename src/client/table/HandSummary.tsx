/**
 * @file The score table shown between hands.
 */

import type { ReactNode } from 'react'
import type { Bid, Team } from '../../shared/hand.ts'
import type { TeamResult } from '../../shared/scoring.ts'
import type { TableView } from '../../shared/protocol.ts'
import { teamName, teamOrder } from './Scores.tsx'

/** A number with its sign, such as +10. */
const signed = (n: number) => (n > 0 ? `+${n}` : String(n))
/** A bid in words. */
const bidText = (bid: Bid) => (bid.blind ? 'Blind nil' : bid.tricks === 0 ? 'Nil' : String(bid.tricks))

/** Explains how the last hand was scored. Rows that don't apply to it are left out. */
export function HandSummary({ view }: { view: TableView }) {
  const summary = view.lastSummary
  if (!summary) return null
  const { bids, tricksTaken, teams, scoresAfter, handNumber } = summary
  const order = teamOrder(view)
  /** Something about both partners, joined by a plus. */
  const pair = (team: Team, show: (seat: number) => ReactNode) => `${show(team)} + ${show(team + 2)}`
  /** Points the team won or lost from nils. */
  const nilPoints = (r: TeamResult) => r.nils.reduce((sum, n) => sum + n.points, 0)
  const rows: [string, (team: Team, r: TeamResult) => ReactNode, boolean?][] = [
    ['Bids', team => pair(team, s => bidText(bids[s]!))],
    ['Tricks', team => pair(team, s => tricksTaken[s])],
    ['Contract', (_, r) => (r.contractMade === null ? '–' : signed(r.contractPoints))],
    ['Nil', (_, r) => signed(nilPoints(r)), teams.some(r => r.nils.length > 0)],
    ['Bags', (_, r) => signed(r.bags)],
    ['Bag penalty', (_, r) => signed(-r.penalty || 0), teams.some(r => r.penalty > 0)],
    ['This hand', (_, r) => signed(r.points)],
    ['Score', team => scoresAfter[team]],
  ]
  return (
    <table className="summary" aria-label={`Hand ${handNumber}`}>
      <caption>Hand {handNumber}</caption>
      <thead><tr><td />{order.map(team => <th key={team} scope="col">{teamName(view, team)}</th>)}</tr></thead>
      <tbody>
        {rows.filter(([, , shown = true]) => shown).map(([label, cell]) => (
          <tr key={label}><th scope="row">{label}</th>{order.map(team => <td key={team}>{cell(team, teams[team])}</td>)}</tr>
        ))}
      </tbody>
    </table>
  )
}
