/**
 * @file One table: connects to it, then shows the lobby, the game, or why it can't be shown.
 */

import { useEffect, useState, useSyncExternalStore } from 'react'
import { Logo } from '../art/Logo.tsx'
import type { Status } from '../connection.ts'
import { TableConnection } from '../connection.ts'
import { Link } from '../router.tsx'
import { Toast } from '../Toast.tsx'
import { GameTable } from '../table/GameTable.tsx'
import { Lobby } from './Lobby.tsx'

/** What to say when the server won't let this device in. */
const ENDED: Partial<Record<Status, string>> = {
  gone: "There's no table with that code. Tables are removed after 7 days without use.",
  full: 'This table already has 20 spectators.',
  blocked: 'Too many wrong table codes. Wait a while and try again.',
}

/**
 * Keeps the connection for as long as the table is open.
 *
 * @param onSignedOut Called when this device is no longer signed in.
 */
export function TableScreen({ code, onSignedOut }: { code: string; onSignedOut: () => Promise<void> }) {
  const [connection] = useState(() => new TableConnection(code))
  const { status, view } = useSyncExternalStore(connection.subscribe, connection.getState)
  useEffect(() => {
    connection.open()
    return () => connection.close()
  }, [connection])
  useEffect(() => { if (status === 'signed-out') void onSignedOut() }, [status, onSignedOut])

  const ended = ENDED[status]
  if (ended || status === 'replaced' || !view) {
    return (
      <main className="page">
        <Logo />
        <p role="status">{ended ?? (status === 'replaced' ? "You're playing on another device." : 'Connecting…')}</p>
        {status === 'replaced' && <button type="button" className="primary" onClick={connection.takeBack}>Play here instead</button>}
        <nav><Link href="/">Home</Link></nav>
      </main>
    )
  }
  return (
    <>
      {view.phase === 'lobby'
        ? <Lobby view={view} send={connection.send} />
        : <GameTable view={view} send={connection.send} onSaid={connection.onSaid} />}
      {status === 'reconnecting' && <p className="reconnecting" role="status">Connection lost. Reconnecting…</p>}
      <Toast onRefused={connection.onRefused} />
    </>
  )
}
