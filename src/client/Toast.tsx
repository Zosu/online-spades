/**
 * @file The short message that appears when the server refuses something.
 */

import { useEffect, useState } from 'react'
import type { RefusalCode } from '../shared/protocol.ts'

/** What to say for each reason. Any other reason gets a general message. */
const TEXT: Partial<Record<RefusalCode, string>> = {
  taken: 'Someone else took that seat first.',
  'seen-other-cards': "You've seen another player's cards this hand.",
  paused: 'The game is paused.',
  'not-ready': 'All four players need to be here.',
  'not-host': 'Only the host can do that.',
  locked: 'That can only change between hands.',
  'not-disconnected': 'They have reconnected, so their seat stays theirs.',
  'not-paused': 'Everyone is back, so the hand carries on.',
  'too-fast': 'Slow down a little.',
  'server-error': 'The server had a problem. Please try again.',
}

/** Briefly explains why something did not happen. */
export function Toast({ onRefused }: { onRefused: (fn: (code: RefusalCode) => void) => () => void }) {
  const [shown, setShown] = useState<{ text: string } | null>(null)
  useEffect(() => onRefused(code => setShown({ text: TEXT[code] ?? "That isn't allowed right now." })), [onRefused])
  useEffect(() => {
    if (!shown) return
    const timer = setTimeout(() => setShown(null), 4000)
    return () => clearTimeout(timer)
  }, [shown])
  return shown && <p className="toast" role="alert">{shown.text}</p>
}
