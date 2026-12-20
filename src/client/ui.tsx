/**
 * @file Small components used on several screens.
 */

import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import type { Face } from '../shared/face.ts'
import { PRESETS, sameFace } from '../shared/face.ts'
import { Avatar } from './art/avatars.tsx'
import { useTapGuard } from './tapGuard.ts'

/**
 * A pop-up window. Escape, or a tap outside it, closes it.
 *
 * It opens as soon as it is drawn, so draw it only while it should be open.
 */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current!.showModal()
    // Browsers focus the first button, which then looks chosen. From here, Tab still goes to it.
    ref.current!.focus()
  }, [])
  return (
    <dialog ref={ref} tabIndex={-1} aria-label={title} onClose={onClose} onClick={e => { if (e.target === ref.current) onClose() }}>
      <div className="dialog-body">
        <h2>{title}</h2>
        {children}
      </div>
    </dialog>
  )
}

/** A button that asks before acting. */
export function ConfirmButton({ label, question, detail, confirm, onConfirm, className, disabled }: {
  label: string; question: string; detail?: string; confirm: string; onConfirm: () => void; className?: string; disabled?: boolean
}) {
  const [asking, setAsking] = useState(false)
  const [guarded, guard] = useTapGuard()
  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={() => { setAsking(true); guard() }}>{label}</button>
      {asking && (
        <Dialog title={question} onClose={() => setAsking(false)}>
          {detail && <p>{detail}</p>}
          <div className="actions">
            <button type="button" onClick={() => setAsking(false)}>Cancel</button>
            <button type="button" className="primary" disabled={guarded} onClick={() => { setAsking(false); onConfirm() }}>{confirm}</button>
          </div>
        </Dialog>
      )}
    </>
  )
}

/** A quick choice of ready-made faces. */
export function AvatarPicker({ value, onChange }: { value: Face; onChange: (face: Face) => void }) {
  return (
    <fieldset className="avatar-picker">
      <legend>Your face</legend>
      {PRESETS.map((face, i) => (
        <label key={i}>
          <input type="radio" name="avatar" aria-label={`Face ${i + 1}`} checked={sameFace(value, face)} onChange={() => onChange(face)} />
          <Avatar face={face} />
        </label>
      ))}
    </fieldset>
  )
}

/** An error message, or nothing when there is none. */
export function Problem({ text }: { text: string | null }) {
  return text ? <p role="alert" className="problem">{text}</p> : null
}
