/**
 * @file Player profiles: names, faces, player codes and signed-in devices.
 *
 * There are no passwords. Each device holds a random token, and the database keeps only its hash. A
 * player code signs in another device, so anyone who has it can play as that person. Never log codes or
 * tokens.
 */

import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import type { Face } from '../shared/face.ts'
import { faceSchema, PRESETS } from '../shared/face.ts'
import type { Db } from './db.ts'
import { transaction } from './db.ts'

/** A player. `code` is private to them. */
export interface Profile { id: string; name: string; face: Face; code: string }

export const MAX_NAME_LENGTH = 16
const MAX_NAME_BYTES = 400
/** No 0/O or 1/I, which are easy to mix up. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CODE_LENGTH = 8

/** Characters that take no visible space, apart from the joiner used inside emoji. */
const INVISIBLE = /(?!\u200d)[\p{Cc}\p{Cf}\u115f\u1160\u2800\u3164\uffa0]/gu
const graphemes = new Intl.Segmenter()

/** Tidies a name, or returns null if it is blank or too long. Length counts visible characters. */
export function cleanName(raw: string): string | null {
  const name = raw.toWellFormed().normalize('NFC').replace(/\s+/g, ' ').replace(INVISIBLE, '').trim()
  if (!/[\p{L}\p{N}\p{P}\p{S}]/u.test(name)) return null
  if (Buffer.byteLength(name) > MAX_NAME_BYTES) return null
  return [...graphemes.segment(name)].length <= MAX_NAME_LENGTH ? name : null
}

/** A code of random characters, from a secure random source. */
export const randomCode = (alphabet: string, length: number): string =>
  Array.from({ length }, () => alphabet[randomInt(alphabet.length)]).join('')

/** The form in which a token is stored. Reading the database doesn't reveal the token. */
const hash = (token: string) => createHash('sha256').update(token).digest('hex')

/** A player code that nobody has. */
function unusedCode(db: Db): string {
  for (;;) {
    const code = randomCode(CODE_ALPHABET, CODE_LENGTH)
    if (!db.prepare('SELECT 1 FROM profiles WHERE code = ?').get(code)) return code
  }
}

/** Signs a device in and returns its token. Only the token's hash is kept here. */
function addDevice(db: Db, profileId: string): string {
  const token = randomBytes(32).toString('base64url')
  db.prepare('INSERT INTO devices (token_hash, profile_id) VALUES (?, ?)').run(hash(token), profileId)
  return token
}

/** Reads a profile row. Profiles from before custom faces have only a face number. */
function readProfile({ id, name, avatar, face, code }: Record<string, unknown>): Profile {
  const saved = typeof face === 'string' ? faceSchema.safeParse(JSON.parse(face)) : null
  return { id: id as string, name: name as string, face: saved?.data ?? PRESETS[Number(avatar)] ?? PRESETS[0], code: code as string }
}

/**
 * Creates a player and signs in the device they are using.
 *
 * @param name A name that has been through `cleanName`.
 */
export function createProfile(db: Db, name: string, face: Face): { profile: Profile; token: string } {
  return transaction(db, () => {
    const profile: Profile = { id: randomUUID(), name, face, code: unusedCode(db) }
    db.prepare('INSERT INTO profiles (id, name, avatar, face, code) VALUES (?, ?, 0, ?, ?)').run(profile.id, name, JSON.stringify(face), profile.code)
    return { profile, token: addDevice(db, profile.id) }
  })
}

/** Signs a new device in with a player code. */
export function claimProfile(db: Db, code: string): { profile: Profile; token: string } | null {
  const wanted = code.replace(/[\s-]/g, '').toUpperCase()
  const row = db.prepare('SELECT id, name, avatar, face, code FROM profiles WHERE code = ?').get(wanted)
  if (!row) return null
  const profile = readProfile(row)
  return { profile, token: addDevice(db, profile.id) }
}

/** A player by id, or null if there is none. */
export function getProfile(db: Db, id: string): Profile | null {
  const row = db.prepare('SELECT id, name, avatar, face, code FROM profiles WHERE id = ?').get(id)
  return row ? readProfile(row) : null
}

/** The player a device is signed in as, or null. */
export function profileByToken(db: Db, token: string): Profile | null {
  const row = db.prepare('SELECT profile_id FROM devices WHERE token_hash = ?').get(hash(token))
  return row ? getProfile(db, row.profile_id as string) : null
}

/** Changes a player's name and face. */
export function updateProfile(db: Db, id: string, { name, face }: { name: string; face: Face }): void {
  db.prepare('UPDATE profiles SET name = ?, face = ? WHERE id = ?').run(name, JSON.stringify(face), id)
}

/** Issues a new player code and signs out every device except the one holding `keepToken`. */
export function replaceCode(db: Db, id: string, keepToken: string): string {
  return transaction(db, () => {
    const code = unusedCode(db)
    db.prepare('UPDATE profiles SET code = ? WHERE id = ?').run(code, id)
    db.prepare('DELETE FROM devices WHERE profile_id = ? AND token_hash <> ?').run(id, hash(keepToken))
    return code
  })
}
