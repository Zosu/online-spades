/**
 * @file The profile page: name, face, player code and statistics.
 */

import type { FormEvent } from 'react'
import { useState } from 'react'
import type { Me } from '../api.ts'
import { claimProfile, problemText, replaceCode, updateProfile } from '../api.ts'
import { Logo } from '../art/Logo.tsx'
import { FaceBuilder } from '../FaceBuilder.tsx'
import { Link } from '../router.tsx'
import { StatsTable } from '../StatsTable.tsx'
import { ConfirmButton, Problem } from '../ui.tsx'

/**
 * The signed-in player's own page.
 *
 * @param onChange Fetches the player again after a change.
 */
export function ProfileScreen({ me, onChange }: { me: Me; onChange: () => Promise<void> }) {
  const [name, setName] = useState(me.profile.name)
  const [face, setFace] = useState(me.profile.face)
  const [code, setCode] = useState(me.profile.code)
  const [problem, setProblem] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const shown = `${code.slice(0, 4)}-${code.slice(4)}`

  /** Does something, then shows the note it returns, or the problem if it fails. */
  const attempt = async (action: () => Promise<string>, special?: Record<number, string>) => {
    setProblem(null)
    setNote('')
    try {
      setNote(await action())
    } catch (error) {
      setProblem(problemText(error, special))
    }
  }
  /** Saves the name and face. */
  const save = (e: FormEvent) => {
    e.preventDefault()
    void attempt(async () => {
      await updateProfile(name, face)
      await onChange()
      return 'Saved.'
    }, { 400: 'Please enter a name of 1 to 16 characters.' })
  }
  /** Copies the player code. */
  const copy = async () => {
    setProblem(null)
    try {
      await navigator.clipboard.writeText(shown)
      setNote('Copied.')
    } catch {
      setProblem('Copying is blocked here. Please write the code down.')
    }
  }
  /** Gets a new player code. */
  const replace = () => void attempt(async () => {
    setCode((await replaceCode()).code)
    return 'Your code has changed.'
  })

  return (
    <main className="page">
      <Logo />
      <form className="panel" onSubmit={save}>
        <label>Your name<input value={name} onChange={e => setName(e.target.value)} required /></label>
        <FaceBuilder value={face} onChange={setFace} />
        <button className="primary">Save</button>
      </form>
      <section className="panel">
        <h2>Your player code</h2>
        <p className="code">{shown}</p>
        <p>Enter this on another device, or in the home-screen app, to play as yourself there. Keep it private: anyone who has it can play as you.</p>
        <p>There are no passwords, so a lost code can’t be recovered unless one of your devices is still signed in.</p>
        <div className="actions">
          <button type="button" onClick={() => void copy()}>Copy code</button>
          <ConfirmButton label="Get a new code" question="Replace your player code?"
            detail="The old code will stop working, and your other devices will be signed out."
            confirm="Replace code" onConfirm={replace} />
        </div>
      </section>
      <SwitchProfile onDone={onChange} />
      <Problem text={problem} />
      <p role="status">{note}</p>
      <section className="panel">
        <h2>Statistics</h2>
        <StatsTable stats={me.stats} />
      </section>
      <nav><Link href="/">Home</Link></nav>
    </main>
  )
}

/** For a device that was set up as someone new by mistake. */
function SwitchProfile({ onDone }: { onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  if (!open) return <button type="button" className="link" onClick={() => setOpen(true)}>Use a different player code</button>
  /** Signs this device in as the player with that code. */
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setProblem(null)
    try {
      await claimProfile(code)
      await onDone()
    } catch (error) {
      setProblem(problemText(error, { 404: "That code doesn't match any player. Check it and try again." }))
    }
  }
  return (
    <form className="panel" onSubmit={e => void submit(e)}>
      <h2>Use a different player code</h2>
      <p>This device will switch to that player. To come back to this one later, you’ll need the code above.</p>
      <label>Player code<input value={code} onChange={e => setCode(e.target.value)} required autoCapitalize="characters" autoComplete="off" spellCheck={false} /></label>
      <Problem text={problem} />
      <div className="actions">
        <button type="button" onClick={() => setOpen(false)}>Cancel</button>
        <button className="primary">Switch</button>
      </div>
    </form>
  )
}
