/**
 * @file Controls for people watching.
 */

import { useState } from 'react'
import { SEATS } from '../../shared/hand.ts'
import type { ClientCommand, TableView, WatchTarget } from '../../shared/protocol.ts'
import { Dialog } from '../ui.tsx'

/** Lets a spectator choose whose cards to see. Open seats offer themselves. */
export function SpectatorControls({ view, send }: { view: TableView; send: (cmd: ClientCommand) => void }) {
  if (view.you.seat !== null) return null
  return <WatchControls view={view} send={send} />
}

/** The button for choosing whose cards to watch, or for stopping between hands. */
function WatchControls({ view, send }: { view: TableView; send: (cmd: ClientCommand) => void }) {
  const [choosing, setChoosing] = useState(false)
  const { you, hand, seats, settings } = view
  /** The name of whoever is in a seat. */
  const nameOf = (seat: number) => seats[seat]!.player?.name ?? 'the open seat'
  // The choice is locked during a hand.
  if (you.watching !== null) {
    return hand ? null : <div className="watch"><button type="button" onClick={() => send({ t: 'watch', target: null })}>Stop watching</button></div>
  }
  const choices: [WatchTarget, string][] = settings.spectatorView === 'all'
    ? [['all', 'Watch hands']]
    : SEATS.filter(s => seats[s]!.player).map(s => [s, `${nameOf(s)}'s hand`])
  return (
    <div className="watch">
      <button type="button" onClick={() => setChoosing(true)}>Watch cards…</button>
      {choosing && (
        <Dialog title="Whose cards?" onClose={() => setChoosing(false)}>
          <p>Once you’ve seen a player’s cards, you can’t change until the next deal, or take over anyone else’s seat before then.</p>
          <div className="actions">
            {choices.map(([target, label]) => <button key={target} type="button" onClick={() => { setChoosing(false); send({ t: 'watch', target }) }}>{label}</button>)}
          </div>
        </Dialog>
      )}
    </div>
  )
}

/** What a spectator is watching, for the list of people. */
export function watchingText(watching: WatchTarget | null, { seats }: TableView): string {
  if (watching === null) return 'watching the table'
  return watching === 'all' ? 'watching all hands' : `watching ${seats[watching]!.player?.name ?? 'an open seat'}`
}
