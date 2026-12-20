/**
 * @file A simple limit on how often something can happen. It is kept in memory, so a restart clears it.
 */

/** Counts uses separately for each key, such as an address or a player's id. */
export interface RateLimiter {
  /** Uses up one allowance. Returns false if there is none left. */
  take(key: string): boolean
  isFull(key: string): boolean
}

const DEFAULT_MAX_KEYS = 5000

/**
 * Allows `max` uses per key in each window, which starts at the key's first use.
 * Memory is bounded to `maxKeys` entries by purging expired ones and, if still full, the oldest.
 */
export function rateLimiter(max: number, windowMs: number, now: () => number = Date.now, maxKeys = DEFAULT_MAX_KEYS): RateLimiter {
  const uses = new Map<string, { count: number; until: number }>()
  /** The key's current window, or null if it has none or it has ended. */
  const current = (key: string) => {
    const entry = uses.get(key)
    return entry && entry.until > now() ? entry : null
  }
  return {
    take(key) {
      const entry = current(key)
      if (entry) return entry.count < max && ++entry.count > 0
      if (uses.size >= Math.min(1000, maxKeys)) for (const [k, e] of uses) if (e.until <= now()) uses.delete(k)
      while (uses.size >= maxKeys) {
        const oldest = uses.keys().next().value
        if (oldest === undefined) break
        uses.delete(oldest)
      }
      uses.set(key, { count: 1, until: now() + windowMs })
      return true
    },
    isFull: key => (current(key)?.count ?? 0) >= max,
  }
}
