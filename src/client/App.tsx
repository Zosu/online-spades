/**
 * @file The app's outer component: finds out who is signed in, then shows the screen for the address.
 */

import { useCallback, useEffect, useState } from 'react'
import type { Me } from './api.ts'
import { getMe, problemText } from './api.ts'
import { Logo } from './art/Logo.tsx'
import { usePath } from './router.tsx'
import { Home } from './screens/Home.tsx'
import { ProfileScreen } from './screens/Profile.tsx'
import { RulesScreen } from './screens/Rules.tsx'
import { TableScreen } from './screens/Table.tsx'
import { Welcome } from './screens/Welcome.tsx'

/** Whether this device is signed in. `me` is null when it has no profile. */
type Session = { status: 'loading' } | { status: 'failed'; why: string } | { status: 'ready'; me: Me | null }

/** Chooses the screen. Without a profile, every address but the rules leads to the welcome page. */
export function App() {
  const path = usePath()
  const [session, setSession] = useState<Session>({ status: 'loading' })
  const refresh = useCallback(async () => {
    try {
      setSession({ status: 'ready', me: await getMe() })
    } catch (error) {
      // Once signed in, a passing network problem should not take away the page you are on.
      setSession(now => (now.status === 'ready' ? now : { status: 'failed', why: problemText(error) }))
    }
  }, [])
  // Also refreshes on returning to the home page, where the list of tables may have changed.
  useEffect(() => { void refresh() }, [refresh, path])

  if (path === '/rules') return <RulesScreen />
  if (session.status === 'loading') return <main className="page"><Logo /><p>Loading…</p></main>
  if (session.status === 'failed') {
    return (
      <main className="page">
        <Logo />
        <p role="alert">{session.why}</p>
        <button type="button" className="primary" onClick={() => void refresh()}>Try again</button>
      </main>
    )
  }
  const { me } = session
  if (!me) return <Welcome onDone={refresh} />
  const table = /^\/t\/([a-z]+)\/?$/i.exec(path)?.[1]?.toUpperCase()
  if (table) return <TableScreen key={table} code={table} onSignedOut={refresh} />
  if (path === '/profile') return <ProfileScreen key={me.profile.id} me={me} onChange={refresh} />
  return <Home me={me} />
}
