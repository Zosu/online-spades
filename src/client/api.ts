/**
 * @file Requests to the server's web API, in `src/server/http.ts`. Games use `connection.ts` instead.
 *
 * Every request throws an ApiError if it fails. `problemText` turns one into words for people.
 */

import type { Face } from '../shared/face.ts'
import type { Stats } from '../shared/protocol.ts'

/** The signed-in player. `code` is their private player code. */
export interface Profile { id: string; name: string; face: Face; code: string }
/** The signed-in player, with their statistics and the tables where they have a seat. */
export interface Me { profile: Profile; stats: Stats; tables: { code: string; phase: 'lobby' | 'playing' | 'gameOver' }[] }
/** Someone's name, face and statistics. */
export interface PersonStats { name: string; face: Face; stats: Stats }

/** `status` is the HTTP status, or 0 when the server could not be reached. */
export class ApiError extends Error {
  status: number
  constructor(status: number) {
    super(`Request failed (${status})`)
    this.status = status
  }
}

/**
 * Sends a request and returns the JSON answer.
 *
 * @throws {ApiError} If the server refuses or can't be reached.
 */
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
  }).catch(() => { throw new ApiError(0) })
  if (!response.ok) throw new ApiError(response.status)
  return response.json() as Promise<T>
}

/** The signed-in player, or null if this device has no profile. */
export const getMe = () => request<Me>('GET', '/api/me').catch((error: ApiError) => {
  if (error.status === 401) return null
  throw error
})
/** Creates a player and signs this device in. */
export const createProfile = (name: string, face: Face) => request('POST', '/api/profile', { name, face })
/** Signs this device in with a player code. */
export const claimProfile = (code: string) => request('POST', '/api/profile/claim', { code })
/** Changes the signed-in player's name and face. */
export const updateProfile = (name: string, face: Face) => request('PATCH', '/api/profile', { name, face })
/** Gets a new player code, which signs out every other device. */
export const replaceCode = () => request<{ code: string }>('POST', '/api/profile/code', {})
/** Creates a table and returns its code. */
export const createTable = () => request<{ code: string }>('POST', '/api/tables', {})
/** Statistics of someone at the same table. */
export const getStats = (id: string) => request<PersonStats>('GET', `/api/stats/${id}`)

/**
 * Explains a failure in words.
 *
 * @param special Better words for certain HTTP statuses, where the reason is known.
 */
export function problemText(error: unknown, special: Record<number, string> = {}): string {
  const status = error instanceof ApiError ? error.status : -1
  return special[status]
    ?? (status === 0 ? "Can't reach the server. Check your connection and try again."
      : status === 429 ? 'Too many attempts. Wait a while and try again.'
        : 'Something went wrong. Please try again.')
}
