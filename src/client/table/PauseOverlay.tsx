/**
 * @file The notice shown while a game is paused because someone is missing.
 */

import type { ClientCommand, MissingSeat, TableView } from '../../shared/protocol.ts'
import { AddBot } from '../Bots.tsx'
import { ConfirmButton } from '../ui.tsx'
import { placeOf, viewpointOf } from './layout.ts'

/** Sends a command to the server. */
type Send = (cmd: ClientCommand) => void

/** Who is missing, and what you can do about it. */
export function MissingSeats({ view, send }: { view: TableView; send: Send }) {
  // Open seats show a spectator what they can do, so here they only need explaining once.
  const listed = view.you.seat === null ? view.missing.filter(m => m.why === 'disconnected') : view.missing
  const claims = view.missing.map(m => view.seats[m.seat]!.claim)
  return (
    <>
      {listed.length > 0 && <ul className="missing">{listed.map(m => <li key={m.seat}><Missing missing={m} view={view} send={send} /></li>)}</ul>}
      {claims.includes(null) && <p>Take an open seat to carry on.</p>}
      {claims.includes('seen-other-cards') && <p className="hint">You’ve seen another player’s cards this hand, so you can’t take an open seat until the next deal.</p>}
    </>
  )
}

/** One missing player or open seat, with what the host can do about it. */
function Missing({ missing: { seat, why }, view, send }: { missing: MissingSeat; view: TableView; send: Send }) {
  const { player } = view.seats[seat]!
  const addBot = view.you.isHost && <AddBot seat={seat} send={send} />
  if (why === 'disconnected') {
    return (
      <>
        <p>{player?.name} has lost their connection.</p>
        {view.you.isHost && (
          <ConfirmButton label="Open seat" question={`Open ${player?.name}'s seat?`} detail="Anyone who hasn't seen other cards can then take it over. They get it back if they return first."
            confirm="Yes, open it" onConfirm={() => send({ t: 'openSeat', seat })} />
        )}
        {addBot}
      </>
    )
  }
  return (
    <>
      <p>The {placeOf(seat, viewpointOf(view))} seat is open.</p>
      {addBot}
    </>
  )
}

/** The notice itself. The host can also cancel the hand. */
export function PauseOverlay({ view, send }: { view: TableView; send: Send }) {
  return (
    <div className={view.you.seat === null ? 'notice low' : 'notice'} role="status">
      <h2>Game paused</h2>
      <MissingSeats view={view} send={send} />
      {view.you.isHost && view.hand && (
        <ConfirmButton label="Cancel hand and redeal" question="Cancel this hand?"
          detail="Nothing from this hand will count. Anyone can then take an open seat, and the same dealer deals again."
          confirm="Yes, cancel the hand" onConfirm={() => send({ t: 'cancelHand', handId: view.hand!.handId })} />
      )}
    </div>
  )
}
