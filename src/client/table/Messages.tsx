/**
 * @file Emoji and phrases: choosing one to send, and remembering what others said.
 */

import { useEffect, useRef, useState } from 'react'
import { EMOJI, PHRASES } from '../../shared/phrases.ts'
import type { ClientCommand } from '../../shared/protocol.ts'
import type { Said } from '../connection.ts'
import { Dialog } from '../ui.tsx'

/** How long a message stays up before it fades. */
const SHOW_MS = 4000
/** The words or emoji a message stands for. */
const textOf = ({ kind, index }: Pick<Said, 'kind' | 'index'>) => (kind === 'emoji' ? EMOJI : PHRASES)[index] ?? ''

/** The latest message from each person, for a few seconds. */
export function useMessages(onSaid: ((fn: (m: Said) => void) => () => void) | undefined): ReadonlyMap<string, string> {
  const [messages, setMessages] = useState<ReadonlyMap<string, string>>(new Map())
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  useEffect(() => {
    const running = timers.current
    const stop = onSaid?.(m => {
      setMessages(old => new Map(old).set(m.from, textOf(m)))
      clearTimeout(running.get(m.from))
      running.set(m.from, setTimeout(() => {
        setMessages(old => { const next = new Map(old); next.delete(m.from); return next })
      }, SHOW_MS))
    })
    return () => {
      stop?.()
      running.forEach(clearTimeout)
    }
    // The listener belongs to the connection, which lasts as long as the table is open.
  }, [])
  return messages
}

/**
 * The button that opens the messages.
 *
 * @param phrases Whether phrases are offered too. Spectators may send only emoji.
 */
export function MessageButton({ phrases, send }: { phrases: boolean; send: (cmd: ClientCommand) => void }) {
  const [open, setOpen] = useState(false)
  /** Sends a message and closes the pop-up. */
  const say = (kind: 'emoji' | 'phrase', index: number) => {
    send({ t: 'say', kind, index })
    setOpen(false)
  }
  return (
    <div className="talk">
      <button type="button" aria-label="Messages" onClick={() => setOpen(true)}>💬</button>
      {open && (
        <Dialog title="Send a message" onClose={() => setOpen(false)}>
          <div className="picker">
            <div className="emoji">{EMOJI.map((e, i) => <button key={e} type="button" onClick={() => say('emoji', i)}>{e}</button>)}</div>
            {phrases && <div className="phrases">{PHRASES.map((p, i) => <button key={p} type="button" onClick={() => say('phrase', i)}>{p}</button>)}</div>}
            <button type="button" className="cancel" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
