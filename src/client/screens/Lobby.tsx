/**
 * @file A table before its game starts: the seats, the link to share, and the rules.
 *
 * Every part keeps the space its fullest state needs, so that nothing moves as people come and go.
 * `test/e2e/steady.spec.ts` checks this.
 */

import { useState } from 'react'
import type { Seat } from '../../shared/hand.ts'
import { SEATS } from '../../shared/hand.ts'
import type { ClientCommand, TableView } from '../../shared/protocol.ts'
import { Avatar } from '../art/avatars.tsx'
import { Logo } from '../art/Logo.tsx'
import { BotLabel, LevelSelect, NEW_BOT_LEVEL } from '../Bots.tsx'
import { Link } from '../router.tsx'
import { ConfirmButton } from '../ui.tsx'
import { SettingsForm } from './SettingsForm.tsx'

/** Sends a command to the server. */
type Send = (cmd: ClientCommand) => void

/** The whole lobby. Only the host can change the rules and start the game. */
export function Lobby({ view, send }: { view: TableView; send: Send }) {
  const { you, missing, spectators } = view
  const host = view.seats.find(s => s.isHost)?.player
  const ready = missing.length === 0
  return (
    <main className="page lobby">
      <Logo />
      <section className="invite">
        <p>Table code</p>
        <p className="code">{view.code}</p>
        <ShareButton code={view.code} />
      </section>
      <section className="panel">
        <div className="lobby-seats">{SEATS.map(seat => <LobbySeat key={seat} seat={seat} view={view} send={send} />)}</div>
        <p role="status" className="waiting">{waitingFor(view) ?? (you.isHost ? 'Everyone is here.' : `Waiting for ${host?.name} to start the game.`)}</p>
        <div className="start">{you.isHost && <button type="button" className="primary" disabled={!ready} onClick={() => send({ t: 'start' })}>Start game</button>}</div>
        <p className="hint watching">{spectators.length > 0 && `Watching: ${spectators.map(s => s.name).join(', ')}`}</p>
      </section>
      <section className="panel">
        <h2>Rules for this table</h2>
        <SettingsForm settings={view.settings} {...(you.isHost && { onChange: settings => send({ t: 'settings', settings }) })} />
      </section>
      <nav><Link href="/">Home</Link> | <Link href="/rules">Rules</Link></nav>
    </main>
  )
}

/** Who the game is waiting for, or null when everyone is here. */
function waitingFor({ missing, seats }: TableView): string | null {
  const open = missing.filter(m => m.why === 'open').length
  if (open > 0) return `Waiting for ${open} more player${open === 1 ? '' : 's'}.`
  const away = missing.map(m => seats[m.seat]!.player?.name)
  return away.length > 0 ? `Waiting for ${away.join(' and ')} to reconnect.` : null
}

/** One seat, with whatever this person may do about it. */
function LobbySeat({ seat, view, send }: { seat: Seat; view: TableView; send: Send }) {
  const { player, connected, isHost } = view.seats[seat]!
  const { you } = view
  const sitHere = <button type="button" className="primary" onClick={() => send({ t: 'sit', seat })}>Sit here</button>
  return (
    <div className={`lobby-seat at-${seat} team-${seat % 2}`} role="group" aria-label={`Seat ${seat + 1}`}>
      <div className={!player ? 'face empty' : connected ? 'face' : 'face away'}>{player && <Avatar face={player.face} />}{player?.bot && you.isHost && <span className="bot-tag">Bot</span>}</div>
      <p className="name">{player ? player.name : 'Empty'}{isHost && <small> (host)</small>}</p>
      <div className="controls">
        {player ? (
          <>
            {player.bot && (you.isHost ? (
              <>
                <LevelSelect name={player.name} value={player.bot} onChange={level => send({ t: 'bot', seat, level })} />
                <button type="button" onClick={() => send({ t: 'openSeat', seat })}>Remove</button>
              </>
            ) : <p className="hint"><BotLabel level={player.bot} /></p>)}
            {player.bot && sitHere}
            {!connected && <p className="hint">Reconnecting…</p>}
            {you.seat === seat && <button type="button" onClick={() => send({ t: 'stand' })}>Stand up</button>}
            {!connected && you.isHost && (
              <ConfirmButton label="Open seat" question={`Open ${player.name}'s seat?`} detail="Anyone can then take it. They get it back if they return first."
                confirm="Yes, open it" onConfirm={() => send({ t: 'openSeat', seat })} />
            )}
          </>
        ) : (
          <>
            {sitHere}
            {you.isHost && <button type="button" onClick={() => send({ t: 'bot', seat, level: NEW_BOT_LEVEL })}>Add bot</button>}
          </>
        )}
      </div>
      <p className="team">Team {(seat % 2) + 1}</p>
    </div>
  )
}

/** Opens the device's share sheet, or copies the link where there is none. */
function ShareButton({ code }: { code: string }) {
  const [note, setNote] = useState('')
  /** Shares the link, copies it, or failing both shows it. */
  const share = async () => {
    const url = `${location.origin}/t/${code}`
    try {
      if (typeof navigator.share === 'function') return await navigator.share({ title: 'Spades', url })
      await navigator.clipboard.writeText(url)
      setNote('Link copied.')
    } catch (error) {
      // Closing the share sheet is not a problem.
      if ((error as Error).name !== 'AbortError') setNote(`Share this link: ${url}`)
    }
  }
  return <><button type="button" onClick={() => void share()}>Share link</button><p role="status" className="hint note">{note}</p></>
}
