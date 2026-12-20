/**
 * @file Profiles, player codes, devices and names.
 */

import { PRESETS } from '../../src/shared/face.ts'
import { beforeEach, expect, test } from 'vitest'
import type { Db } from '../../src/server/db.ts'
import { openDb } from '../../src/server/db.ts'
import { claimProfile, cleanName, createProfile, getProfile, profileByToken, replaceCode, updateProfile } from '../../src/server/profiles.ts'

let db: Db
beforeEach(() => { db = openDb(':memory:') })

const family = '👨‍👩‍👧‍👦'
test.each([
  ['  Ann  ', 'Ann'], ['', null], ['   ', null], ['\u200b\u200b', null], ['\u200d', null], ['\u3164', null],
  ['a'.repeat(16), 'a'.repeat(16)], ['a'.repeat(17), null], [family.repeat(16), family.repeat(16)],
  ['e' + '\u0301'.repeat(300), null], ['<b>Bo</b>', '<b>Bo</b>'], ['A\nB', 'A B'], ['\u202eevil', 'evil'], ['José', 'José'],
])('cleanName(%j)', (raw, want) => expect(cleanName(raw)).toBe(want))

test('a device is recognised by its token', () => {
  const { profile, token } = createProfile(db, 'Ann', PRESETS[3])
  expect(profileByToken(db, token)).toEqual(profile)
  expect(profile).toMatchObject({ name: 'Ann', face: PRESETS[3] })
  expect(profileByToken(db, 'wrong')).toBeNull()
})

test('player codes are 8 unambiguous characters', () =>
  expect(createProfile(db, 'Ann', PRESETS[0]).profile.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/))

test('a player code works on a second device, ignoring case, spaces and dashes', () => {
  const a = createProfile(db, 'Ann', PRESETS[0])
  const { code } = a.profile
  const second = claimProfile(db, ` ${code.slice(0, 4).toLowerCase()}-${code.slice(4)} `)!
  expect([second.profile.id, second.token === a.token]).toEqual([a.profile.id, false])
  expect(profileByToken(db, second.token)?.id).toBe(a.profile.id)
  expect(claimProfile(db, 'ZZZZZZZZ')).toBeNull()
})

test('replacing the code signs out other devices and ends the old code', () => {
  const a = createProfile(db, 'Ann', PRESETS[0])
  const other = claimProfile(db, a.profile.code)!
  const code = replaceCode(db, a.profile.id, a.token)
  expect(profileByToken(db, other.token)).toBeNull()
  expect(profileByToken(db, a.token)?.code).toBe(code)
  expect(claimProfile(db, a.profile.code)).toBeNull()
})

test('name and face can change', () => {
  const { profile } = createProfile(db, 'Ann', PRESETS[0])
  updateProfile(db, profile.id, { name: 'Anna', face: PRESETS[5] })
  expect(getProfile(db, profile.id)).toEqual({ ...profile, name: 'Anna', face: PRESETS[5] })
})

test('tokens are not stored in readable form', () => {
  const { token } = createProfile(db, 'Ann', PRESETS[0])
  expect(JSON.stringify(db.prepare('SELECT * FROM devices').all())).not.toContain(token)
})
