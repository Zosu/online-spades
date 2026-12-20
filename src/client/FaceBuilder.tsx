/**
 * @file The face editor on the welcome and profile pages.
 */

import type { KeyboardEvent } from 'react'
import { useId, useRef, useState } from 'react'
import type { Face, PartKey, PersonFace } from '../shared/face.ts'
import { CHARACTERS, FACE_PARTS, PRESETS, randomFace, sameFace } from '../shared/face.ts'
import { Avatar } from './art/avatars.tsx'

/** A tab: one part of a face, or the ready-made faces. */
type Tab = PartKey | 'ready'
const TABS: [Tab, string][] = [
  ['skin', 'Skin'], ['eyes', 'Eyes'], ['hair', 'Hair'], ['hairColor', 'Hair color'],
  ['mouth', 'Mouth'], ['beard', 'Facial hair'], ['ready', 'Pre-made'],
]
/** Every ready-made face, with its name. */
const READY: [Face, string][] = [
  ...PRESETS.map((face, i): [Face, string] => [face, `Face ${i + 1}`]),
  ...CHARACTERS.map(([id, label]): [Face, string] => [{ kind: 'character', id }, label]),
]

/** Builds a face part by part. Every choice is drawn on the face made so far. */
export function FaceBuilder({ value, onChange }: { value: Face; onChange: (face: Face) => void }) {
  const [tab, setTab] = useState<Tab>('skin')
  const id = useId()
  const tabs = useRef(new Map<Tab, HTMLButtonElement>())
  // Characters have no parts, so choosing a part returns to the last person.
  const lastPerson = useRef<PersonFace>(PRESETS[0])
  if (value.kind === 'person') lastPerson.current = value

  const choices: [Face, string][] = tab === 'ready'
    ? READY
    : FACE_PARTS[tab].map(([part, label]) => [{ ...lastPerson.current, [tab]: part } as Face, label])

  /** Moves between tabs with the arrow keys, as screen reader users expect. */
  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (step === 0) return
    e.preventDefault()
    const now = TABS.findIndex(([key]) => key === tab)
    const [next] = TABS[(now + step + TABS.length) % TABS.length]!
    setTab(next)
    tabs.current.get(next)?.focus()
  }

  return (
    <div className="face-builder">
      <div className="face-preview"><Avatar face={value} /></div>
      <button type="button" onClick={() => onChange(randomFace(max => Math.floor(Math.random() * max)))}>Surprise me</button>
      <div className="face-tabs" role="tablist" aria-label="Parts of your face" onKeyDown={onKeyDown}>
        {TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" id={`${id}-${key}`} aria-selected={tab === key} aria-controls={`${id}-panel`} tabIndex={tab === key ? 0 : -1}
            ref={button => { if (button) tabs.current.set(key, button) }} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>
      <div className="avatar-picker" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab}`}>
        {choices.map(([face, label]) => (
          <label key={label} title={label}>
            <input type="radio" name={id} aria-label={label} checked={sameFace(value, face)} onChange={() => onChange(face)} />
            <Avatar face={face} />
          </label>
        ))}
      </div>
    </div>
  )
}
