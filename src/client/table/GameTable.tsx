/**
 * @file The whole game screen, which puts every part of the table in its place.
 *
 * The layout rule: nothing in the grid may change size during a game. Anything temporary floats above
 * it. `test/e2e/steady.spec.ts` checks this, and the layout is in `styles.css`.
 */

import type { CSSProperties } from 'react'
import { useEffect, useState } from 'react'
import type { Card } from '../../shared/cards.ts'
import { SEATS } from '../../shared/hand.ts'
import type { ClientCommand, TableView } from '../../shared/protocol.ts'
import { Logo } from '../art/Logo.tsx'
import type { Said } from '../connection.ts'
import { usePrefs } from '../prefs.ts'
import { useTapGuard } from '../tapGuard.ts'
import { BigSpade } from './BigSpade.tsx'
import { Bubble } from './Bubble.tsx'
import { preloadCourts } from './CardFace.tsx'
import { GameOver } from './GameOver.tsx'
import { Hand } from './Hand.tsx'
import { HandSummary } from './HandSummary.tsx'
import { placeOf, viewpointOf } from './layout.ts'
import { MessageButton, useMessages } from './Messages.tsx'
import { PauseOverlay } from './PauseOverlay.tsx'
import { PersonStats } from './PersonStats.tsx'
import { ActionBox, DealButton, Strip } from './Prompt.tsx'
import { Scores } from './Scores.tsx'
import { Seat } from './Seat.tsx'
import { SpectatorControls } from './Spectators.tsx'
import { TableMenu } from './TableMenu.tsx'
import { Tricks } from './Trick.tsx'
import { useHeldTrick } from './trickHold.ts'

/** Milliseconds for each speed setting, 1 (slow) to 5 (fast). */
const MOVE_MS = [600, 450, 300, 200, 120]
/** How long a finished trick takes from its last card until it is gone, for each speed setting. */
const HOLD_MS = [2000, 1600, 1200, 800, 500]

/**
 * The table as this person sees it.
 *
 * @param send Sends a command to the server.
 * @param onSaid Listens for messages from people at the table.
 */
export function GameTable({ view, send: sendNow, onSaid }: {
  view: TableView
  send: (cmd: ClientCommand) => void
  onSaid?: (fn: (m: Said) => void) => () => void
}) {
  const { speed, muted } = usePrefs()
  const moveMs = MOVE_MS[speed - 1]!
  const holdMs = HOLD_MS[speed - 1]!
  const holding = useHeldTrick(view, holdMs, moveMs)
  const held = holding.trick
  const messages = useMessages(onSaid)
  const [guarded, guard] = useTapGuard()
  /** Sends a command unless one was sent moments ago, so that a double tap counts once. */
  const send = (cmd: ClientCommand) => {
    if (guarded) return
    sendNow(cmd)
    guard()
  }
  const [statsOf, setStatsOf] = useState<string | null>(null)
  /** The card picked to trade, before confirming, and the hand it belongs to. */
  const [pick, setPick] = useState<{ handId: string; card: Card } | null>(null)

  const { hand, you, seats, spectators } = view
  const viewpoint = viewpointOf(view)
  const isMine = you.seat !== null
  const paused = view.phase === 'playing' && view.missing.length > 0
  const myTurnToPlay = isMine && !paused && !guarded && hand?.phase === 'playing' && hand.turn === you.seat
  const choosing = !paused && you.seat !== null && hand !== null && hand.choosing.includes(you.seat)
  const picked = pick?.handId === hand?.handId ? pick?.card ?? null : null
  useEffect(preloadCourts, [])
  /** What someone is saying now, unless they are muted. */
  const heard = (id: string | undefined) => (id && !muted.includes(id) ? messages.get(id) ?? null : null)
  const people = [...seats.flatMap(s => s.player ?? []), ...spectators]

  return (
    <main className={you.watching === 'all' ? 'table all-hands' : 'table'} style={{ '--move': `${moveMs}ms` } as CSSProperties}>
      <header>
        <TableMenu view={view} send={send} onStats={setStatsOf} />
        <Logo />
        <span className="table-code">{spectators.length > 0 && <small title="Spectators">👁 {spectators.length}</small>} {view.code}</span>
      </header>
      <div className="felt">
        {SEATS.map(seat => (
          <Seat key={seat} view={view} seat={seat} place={placeOf(seat, viewpoint)} bubble={heard(seats[seat]!.player?.id)} onOpen={setStatsOf}
            onSit={() => send({ t: 'sit', seat })} />
        ))}
        <Tricks view={view} held={holding} viewpoint={viewpoint} holdMs={holdMs} moveMs={moveMs} />
        <BigSpade handId={hand?.handId ?? null} broken={hand?.spadesBroken ?? false} />
        {(paused || (!hand && !held)) && (
          <div className="between">
            {paused && <PauseOverlay view={view} send={send} />}
            {!hand && !held && view.phase === 'gameOver' && <GameOver view={view} send={send} />}
            {!hand && !held && <HandSummary view={view} />}
            {!hand && !paused && <DealButton view={view} send={send} busy={guarded} />}
          </div>
        )}
        {!paused && <ActionBox view={view} send={send} busy={guarded} picked={picked} />}
        <Strip view={view} />
        {hand ? (
          <Hand key={hand.handId} cards={hand.hands[viewpoint]!} count={seats[viewpoint]!.cardCount} legal={choosing ? hand.hands[viewpoint]! : myTurnToPlay ? hand.legal : null}
            selected={choosing ? picked : hand.gave ?? undefined}
            onPlay={choosing ? card => setPick({ handId: hand.handId, card })
              : isMine ? card => send({ t: 'act', handId: hand.handId, action: { type: 'play', card } }) : null} />
        ) : <div className="hand" />}
        <SpectatorControls view={view} send={send} />
        <MessageButton phrases={isMine} send={sendNow} />
        <Scores view={view} />
        <div className="said">{spectators.map(s => <Bubble key={s.id} text={heard(s.id) && `${s.name}: ${heard(s.id)}`} />)}</div>
      </div>
      {statsOf && <PersonStats id={statsOf} name={people.find(p => p.id === statsOf)?.name ?? 'Statistics'} onClose={() => setStatsOf(null)} />}
    </main>
  )
}
