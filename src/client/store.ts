/**
 * @file A tiny store for values that live outside components. Used by the connection, router and preferences.
 */

/** A minimal value that components can subscribe to with useSyncExternalStore. */
export function createStore<T>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(next: T) {
      value = next
      listeners.forEach(fn => fn())
    },
    subscribe: (fn: () => void) => {
      listeners.add(fn)
      return () => { listeners.delete(fn) }
    },
  }
}
