/**
 * @file The home page: create a table, join one by code, or return to one where you have a seat.
 */

import type { FormEvent } from 'react'
import { useState } from 'react'
import type { Me } from '../api.ts'
import { createTable, problemText } from '../api.ts'
import { Avatar } from '../art/avatars.tsx'
import { Logo } from '../art/Logo.tsx'
import { Link, navigate } from '../router.tsx'
import { Problem } from '../ui.tsx'

/** Accepts a table code in any case, with spaces, or a whole table link. */
function readCode(typed: string): string | null {
  const code = typed.replace(/^.*\/t\//, '').replace(/[^a-z]/gi, '').toUpperCase()
  return code.length === 5 ? code : null
}

/** What a table is doing, in words. */
const PHASES = { lobby: 'in the lobby', playing: 'playing', gameOver: 'game over' }

/** The home page for a signed-in player. */
export function Home({ me }: { me: Me }) {
  const [typed, setTyped] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  /** Opens the table whose code was typed. */
  const join = (e: FormEvent) => {
    e.preventDefault()
    const code = readCode(typed)
    if (code) navigate(`/t/${code}`)
    else setProblem('A table code is 5 letters.')
  }
  /** Creates a table and opens it. */
  const create = async () => {
    setBusy(true)
    try {
      navigate(`/t/${(await createTable()).code}`)
    } catch (error) {
      setProblem(problemText(error))
      setBusy(false)
    }
  }

  return (
    <main className="page">
      <Logo />
      <Link href="/profile" className="me"><Avatar face={me.profile.face} /><span>{me.profile.name}</span></Link>
      <section className="panel">
        <button type="button" className="primary" disabled={busy} onClick={() => void create()}>Create a table</button>
        <form className="join" onSubmit={join}>
          <label>Table code<input value={typed} onChange={e => setTyped(e.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false} /></label>
          <button>Join</button>
        </form>
        <Problem text={problem} />
      </section>
      {me.tables.length > 0 && (
        <section className="panel">
          <h2>Your tables</h2>
          <ul className="tables">
            {me.tables.map(t => <li key={t.code}><Link href={`/t/${t.code}`}><strong>{t.code}</strong> {PHASES[t.phase]}</Link></li>)}
          </ul>
        </section>
      )}
      <nav><Link href="/profile">Profile and statistics</Link> | <Link href="/rules">Rules</Link></nav>
    </main>
  )
}
