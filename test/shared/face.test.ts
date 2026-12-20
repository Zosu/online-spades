/**
 * @file Which faces exist, and checking them.
 */

import { expect, test } from 'vitest'
import { CHARACTERS, FACE_PARTS, faceSchema, PRESETS, randomFace } from '../../src/shared/face.ts'

/** Whether a face is accepted. */
const valid = (face: unknown) => faceSchema.safeParse(face).success

test('offers the agreed number of choices, each with its own name', () => {
  const counts = Object.fromEntries(Object.entries(FACE_PARTS).map(([part, options]) => [part, options.length]))
  expect(counts).toEqual({ skin: 12, eyes: 14, hair: 16, hairColor: 20, mouth: 12, beard: 9 })
  for (const options of [...Object.values(FACE_PARTS), CHARACTERS]) {
    expect(new Set(options.map(([id]) => id)).size).toBe(options.length)
    expect(new Set(options.map(([, label]) => label)).size).toBe(options.length)
  }
})

test('there are 12 ready-made people and 4 characters, all valid', () => {
  expect([PRESETS.length, CHARACTERS.length]).toEqual([12, 4])
  for (const face of PRESETS) expect(valid(face)).toBe(true)
  for (const [id] of CHARACTERS) expect(valid({ kind: 'character', id })).toBe(true)
})

test.each([
  null, 3, {}, { ...PRESETS[0], eyes: 'lasers' }, { ...PRESETS[0], skin: 'url(https://evil.example)' },
  { ...PRESETS[0], extra: 1 }, { kind: 'person' }, { kind: 'character', id: 'dragon' },
])('refuses %o', face => expect(valid(face)).toBe(false))

test('random faces are valid people that use the random source', () => {
  expect(randomFace(() => 0)).not.toEqual(randomFace(max => max - 1))
  for (let i = 0; i < 50; i++) expect(faceSchema.parse(randomFace(max => Math.floor(Math.random() * max))).kind).toBe('person')
})
