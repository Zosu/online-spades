/**
 * @file Choices that belong to this browser: animation speed and who is muted. They are never sent to the server.
 */

import { useSyncExternalStore } from 'react'
import { createStore } from './store.ts'

/** Animation speed, from 1 (slow) to 5 (fast). */
export type Speed = 1 | 2 | 3 | 4 | 5
/** `muted` holds player ids. */
export interface Prefs { speed: Speed; muted: string[] }

const KEY = 'spades-prefs'

/** Reads the saved choices, ignoring anything missing or damaged. */
function load(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>
    return {
      speed: [1, 2, 3, 4, 5].includes(saved.speed!) ? saved.speed! : 3,
      muted: Array.isArray(saved.muted) ? saved.muted.filter(id => typeof id === 'string') : [],
    }
  } catch {
    return { speed: 3, muted: [] }
  }
}

const prefs = createStore(load())

/** Changes some choices and saves them. */
export function setPrefs(change: Partial<Prefs>) {
  prefs.set({ ...prefs.get(), ...change })
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs.get()))
  } catch {
    // Storage can be unavailable in private windows; the choice still lasts for this visit.
  }
}

/** The current choices. The component is drawn again when they change. */
export const usePrefs = (): Prefs => useSyncExternalStore(prefs.subscribe, prefs.get)
