/**
 * @file The table's menu: animation speed, people, leaving, and the rules.
 */

import { useState } from 'react'
import type { ClientCommand, TableView } from '../../shared/protocol.ts'
import type { Seat } from '../../shared/hand.ts'
import { BotLabel, LevelSelect } from '../Bots.tsx'
import type { Speed } from '../prefs.ts'
import { setPrefs, usePrefs } from '../prefs.ts'
import { Link } from '../router.tsx'
import { RulesText } from '../screens/RulesText.tsx'
import { SettingsForm } from '../screens/SettingsForm.tsx'
import { ConfirmButton, Dialog } from '../ui.tsx'
import { watchingText } from './Spectators.tsx'

/**
 * The menu button and its pop-up.
 *
 * @param onStats Opens someone's statistics.
 */
export function TableMenu({ view, send, onStats }: {
  view: TableView; send: (cmd: ClientCommand) => void; onStats: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const { speed, muted } = usePrefs()
  const { you } = view
  /** Closes the menu. */
  const close = () => setOpen(false)
  const people = [
    ...view.seats.flatMap(s => (s.player && !s.player.bot ? [{ ...s.player, note: s.isHost ? 'playing, host' : 'playing' }] : [])),
    ...view.spectators.map(s => ({ ...s, note: watchingText(s.watching, view) })),
  ]
  const bots = view.seats.flatMap(({ player }, seat) => (player?.bot ? [{ ...player, bot: player.bot, seat: seat as Seat }] : []))
  /** Mutes someone, or hears them again. */
  const toggleMute = (id: string) => setPrefs({ muted: muted.includes(id) ? muted.filter(m => m !== id) : [...muted, id] })

  return (
    <>
      <button type="button" className="menu-button" aria-label="Menu" onClick={() => setOpen(true)}>☰</button>
      {open && (
        <Dialog title={`Table ${view.code}`} onClose={close}>
          <label className="slider">
            Animation speed
            <input type="range" min={1} max={5} value={speed} onChange={e => setPrefs({ speed: Number(e.target.value) as Speed })} />
          </label>
          <div className="actions">
            {you.seat !== null && view.phase === 'playing' && (
              <ConfirmButton label="Give up my seat" question="Give up your seat?" detail="The game pauses until someone takes your place. They continue with your cards and your team's score."
                confirm="Yes, give it up" onConfirm={() => { close(); send({ t: 'stand' }) }} />
            )}
            {you.seat !== null && view.phase === 'gameOver' && <button type="button" onClick={() => { close(); send({ t: 'stand' }) }}>Give up my seat</button>}
            {you.isHost && view.phase === 'playing' && (
              <ConfirmButton label="End game" question="End this game?" detail="Everyone returns to the lobby and nobody wins. Finished hands still count in statistics."
                confirm="Yes, end the game" onConfirm={() => { close(); send({ t: 'endGame' }) }} />
            )}
          </div>
          <h3>People</h3>
          <ul className="people">
            {people.map(p => (
              <li key={p.id} aria-label={p.name}>
                <button type="button" className="link" onClick={() => onStats(p.id)}>{p.name}</button>
                <span className="note">{p.note}</span>
                {p.id !== you.id && <button type="button" aria-label={`${muted.includes(p.id) ? 'Unmute' : 'Mute'} ${p.name}`} onClick={() => toggleMute(p.id)}>{muted.includes(p.id) ? 'Unmute' : 'Mute'}</button>}
              </li>
            ))}
            {bots.map(b => (
              <li key={b.id} aria-label={b.name}>
                <span>{b.name}</span>
                <span className="note">{you.isHost ? 'Bot' : <BotLabel level={b.bot} />}</span>
                {you.isHost && <LevelSelect name={b.name} value={b.bot} onChange={level => send({ t: 'bot', seat: b.seat, level })} />}
              </li>
            ))}
          </ul>
          {view.statsOff && <p>Statistics are off for this game because a bot has played.</p>}
          <h3>Rules for this table</h3>
          <SettingsForm settings={view.settings} />
          <details><summary>How to play</summary><RulesText /></details>
          <div className="actions"><button type="button" className="primary" onClick={close}>Back to the table</button> <Link href="/">Home</Link></div>
        </Dialog>
      )}
    </>
  )
}
