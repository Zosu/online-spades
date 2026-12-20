/**
 * @file The page for a device without a profile.
 */

import type { FormEvent } from 'react'
import { useState } from 'react'
import type { Face } from '../../shared/face.ts'
import { PRESETS } from '../../shared/face.ts'
import { claimProfile, createProfile, problemText } from '../api.ts'
import { Logo } from '../art/Logo.tsx'
import { FaceBuilder } from '../FaceBuilder.tsx'
import { AvatarPicker, Problem } from '../ui.tsx'

/** First visit on this device: make a profile, or bring one over with a player code. */
export function Welcome({ onDone }: { onDone: () => Promise<void> }) {
  const [hasCode, setHasCode] = useState(false)
  const [name, setName] = useState('')
  const [face, setFace] = useState<Face>(() => PRESETS[Math.floor(Math.random() * PRESETS.length)]!)
  const [customizing, setCustomizing] = useState(false)
  const [code, setCode] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  /** Makes a profile, or signs in with a player code. */
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setProblem(null)
    try {
      await (hasCode ? claimProfile(code) : createProfile(name, face))
      await onDone()
    } catch (error) {
      setProblem(problemText(error, {
        400: hasCode ? 'Please check the code and try again.' : 'Please enter a name of 1 to 16 characters.',
        404: "That code doesn't match any player. Check it and try again.",
      }))
    }
    setBusy(false)
  }

  return (
    <main className="page">
      <Logo />
      <form className="panel" onSubmit={e => void submit(e)}>
        {hasCode ? (
          <label>Player code<input value={code} onChange={e => setCode(e.target.value)} required autoCapitalize="characters" autoComplete="off" spellCheck={false} /></label>
        ) : (
          <>
            <label>Your name<input value={name} onChange={e => setName(e.target.value)} required autoComplete="nickname" /></label>
            {customizing ? <FaceBuilder value={face} onChange={setFace} /> : (
              <>
                <AvatarPicker value={face} onChange={setFace} />
                <button type="button" onClick={() => setCustomizing(true)}>Customize</button>
              </>
            )}
          </>
        )}
        <Problem text={problem} />
        <button className="primary" disabled={busy}>Continue</button>
      </form>
      <button type="button" className="link" onClick={() => { setHasCode(!hasCode); setProblem(null) }}>
        {hasCode ? "I'm new here" : 'I have a player code'}
      </button>
      {!hasCode && <p className="hint">Played before on another device, or just added this to your home screen? Use your player code to keep your name, statistics and seat.</p>}
    </main>
  )
}
