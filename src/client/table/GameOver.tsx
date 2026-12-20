/**
 * @file The notice at the end of a game.
 */

import type { ClientCommand, TableView } from '../../shared/protocol.ts'
import { MissingSeats } from './PauseOverlay.tsx'
import { teamName } from './Scores.tsx'

/** Who won, and what the host can do next. */
export function GameOver({ view, send }: { view: TableView; send: (cmd: ClientCommand) => void }) {
  const { winner, scores, you, missing, seats } = view
  if (winner === null) return null
  const host = seats.find(s => s.isHost)?.player?.name ?? 'the host'
  return (
    <div className="notice">
      <h2>{teamName(view, winner)} win!</h2>
      <p>{scores[winner]} to {scores[winner === 0 ? 1 : 0]}</p>
      <MissingSeats view={view} send={send} />
      {you.isHost ? (
        <div className="actions">
          <button type="button" className="primary" disabled={missing.length > 0} onClick={() => send({ t: 'rematch' })}>Rematch</button>
          <button type="button" onClick={() => send({ t: 'toLobby' })}>Back to lobby</button>
        </div>
      ) : <p>Waiting for {host} to choose what’s next.</p>}
    </div>
  )
}
