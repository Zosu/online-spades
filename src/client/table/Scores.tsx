/**
 * @file The small score table, and what each team is called.
 */

import type { Team } from '../../shared/hand.ts'
import { teamOf } from '../../shared/hand.ts'
import type { TableView } from '../../shared/protocol.ts'

/** "You & Cat" for your own team, "Bob & Dan" for the other. */
export const teamName = (view: TableView, team: Team): string => teamNames(view, team).join(' & ')

/** A team's two names, with yours first if it is your team. */
function teamNames({ seats, you }: TableView, team: Team): [string, string] {
  /** "You" for your own seat, and the player's name for any other. */
  const name = (seat: number) => (seat === you.seat ? 'You' : seats[seat]!.player?.name ?? 'Open seat')
  const [a, b] = [team, team + 2]
  return you.seat === b ? [name(b), name(a)] : [name(a), name(b)]
}

/** Your own team first. */
export const teamOrder = ({ you }: TableView): [Team, Team] => (you.seat !== null && teamOf(you.seat) === 1 ? [1, 0] : [0, 1])

/** Each team's score and bags. */
export function Scores({ view }: { view: TableView }) {
  return (
    <table className="scores" aria-label="Scores">
      <thead><tr><th scope="col">Team</th><th scope="col">Score</th><th scope="col">Bags</th></tr></thead>
      <tbody>
        {teamOrder(view).map(team => {
          const [first, second] = teamNames(view, team)
          return <tr key={team}><th scope="row"><span>{first} & </span><span>{second}</span></th><td>{view.scores[team]}</td><td>{view.bags[team]}</td></tr>
        })}
      </tbody>
    </table>
  )
}
