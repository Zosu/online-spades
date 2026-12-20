// @vitest-environment jsdom
/**
 * @file Faces on screen: the drawings and the face editor.
 */

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test, vi } from 'vitest'
import { Avatar } from '../../src/client/art/avatars.tsx'
import { FaceBuilder } from '../../src/client/FaceBuilder.tsx'
import type { Face, PartKey } from '../../src/shared/face.ts'
import { CHARACTERS, FACE_PARTS, PRESETS } from '../../src/shared/face.ts'

/** A face's drawing as text, for comparing. */
const draw = (face: Face) => renderToStaticMarkup(<Avatar face={face} />)

test.each(Object.keys(FACE_PARTS) as PartKey[])('every choice of %s looks different', part => {
  // Glasses and beards hide nothing here, so each option must change the drawing by itself.
  const base = { ...PRESETS[0], beard: 'full' } as const
  const drawings = FACE_PARTS[part].map(([id]) => draw({ ...base, [part]: id } as Face))
  expect(new Set(drawings).size).toBe(FACE_PARTS[part].length)
})

test('every character looks different, and any face can wear the dealer hat', () => {
  const faces: Face[] = [...PRESETS, ...CHARACTERS.map(([id]): Face => ({ kind: 'character', id }))]
  expect(new Set(faces.map(draw)).size).toBe(16)
  for (const face of faces) expect(renderToStaticMarkup(<Avatar face={face} dealer />)).toContain('DEALER')
})

/** Shows the face editor, starting from this face. */
function show(initial: Face = PRESETS[0]) {
  const onChange = vi.fn()
  function Harness() {
    const [face, setFace] = useState(initial)
    return <FaceBuilder value={face} onChange={f => { onChange(f); setFace(f) }} />
  }
  render(<Harness />)
  return { onChange, user: userEvent.setup(), latest: () => onChange.mock.lastCall![0] as Face }
}
/** A tab by its name. */
const tab = (name: string) => screen.getByRole('tab', { name })
/** A choice by its name. */
const choice = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name })

test('changes one part at a time, keeping the rest', async () => {
  const { user, latest } = show()
  await user.click(tab('Eyes'))
  await user.click(choice('Sunglasses'))
  await user.click(tab('Facial hair'))
  await user.click(choice('Full beard'))
  expect(latest()).toEqual({ ...PRESETS[0], eyes: 'sunglasses', beard: 'full' })
  expect(choice('Full beard').checked).toBe(true)
})

test('a ready-made person is a starting point', async () => {
  const { user, latest } = show()
  await user.click(tab('Pre-made'))
  expect(screen.getAllByRole('radio')).toHaveLength(16)
  await user.click(choice('Face 4'))
  await user.click(tab('Hair'))
  await user.click(choice('Bald'))
  expect(latest()).toEqual({ ...PRESETS[3], hair: 'bald' })
})

test('choosing a part after a character goes back to the last person', async () => {
  const { user, latest } = show(PRESETS[5])
  await user.click(tab('Pre-made'))
  await user.click(choice('Robot'))
  expect(latest()).toEqual({ kind: 'character', id: 'robot' })
  await user.click(tab('Mouth'))
  await user.click(choice('Frown'))
  expect(latest()).toEqual({ ...PRESETS[5], mouth: 'frown' })
})

test('Surprise me makes a new person', async () => {
  const { user, latest, onChange } = show()
  await user.click(screen.getByRole('button', { name: 'Surprise me' }))
  expect(onChange).toHaveBeenCalledTimes(1)
  expect(latest().kind).toBe('person')
})

test('tabs work from the keyboard', async () => {
  const { user } = show()
  tab('Skin').focus()
  await user.keyboard('{ArrowRight}')
  expect(tab('Eyes').getAttribute('aria-selected')).toBe('true')
  expect(document.activeElement).toBe(tab('Eyes'))
  await user.keyboard('{ArrowLeft}{ArrowLeft}')
  expect(tab('Pre-made').getAttribute('aria-selected')).toBe('true')
})
