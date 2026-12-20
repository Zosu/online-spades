/**
 * @file Hands of cards: the large one along the bottom, and the small ones beside other players.
 */

import type { CSSProperties } from 'react'
import { useState } from 'react'
import type { Card } from '../../shared/cards.ts'
import { suitOf } from '../../shared/cards.ts'
import { CardFace } from './CardFace.tsx'

/** A card's position in the hand, as a CSS variable for the stylesheet. */
const delay = (i: number) => ({ '--i': i }) as CSSProperties

/** The large hand at the bottom: yours to play, or one you are watching. */
export function Hand({ cards, count, legal, selected, onPlay }: {
  /** Null while the cards are face down. */
  cards: Card[] | null
  count: number
  /** Cards that can be played now, or null when it is not your turn. */
  legal: Card[] | null
  /** Set while choosing a card rather than playing one: the card picked so far, if any. */
  selected?: Card | null | undefined
  onPlay: ((card: Card) => void) | null
}) {
  const [startedFaceDown] = useState(!cards)
  if (!cards) {
    return <div className="hand">{Array.from({ length: count }, (_, i) => <div key={i} className="slot" style={delay(i)}><div className="card back" /></div>)}</div>
  }
  return (
    <div className={startedFaceDown ? 'hand turned' : 'hand'}>
      {cards.map((card, i) => {
        const playable = legal?.includes(card) ?? false
        return (
          <div key={card} className="slot" style={delay(i)}>
            {onPlay ? (
              <button type="button" aria-disabled={!playable} aria-pressed={selected === undefined ? undefined : selected === card}
                className={legal && !playable ? 'card dim' : 'card'} onClick={() => { if (playable) onPlay(card) }}>
                <CardFace card={card} />
              </button>
            ) : <div className="card"><CardFace card={card} /></div>}
          </div>
        )
      })}
    </div>
  )
}

/** A hand beside another player with a row for each suit, so that every card can be read in little space. */
export function SuitHand({ cards }: { cards: Card[] }) {
  return (
    <div className="suit-hand">
      {[...new Set(cards.map(suitOf))].map(suit => (
        <div key={suit} className="suit-row">
          {cards.filter(c => suitOf(c) === suit).map(card => <div key={card} className="slot"><div className="card"><CardFace card={card} /></div></div>)}
        </div>
      ))}
    </div>
  )
}

/** A small hand beside another player. */
export function SmallHand({ cards, count }: { cards: Card[] | null; count: number }) {
  return (
    <div className="small-hand" {...(!cards && count > 0 && { role: 'img', 'aria-label': `${count} cards` })}>
      {cards
        ? cards.map(card => <div key={card} className="slot"><div className="card"><CardFace card={card} /></div></div>)
        : Array.from({ length: count }, (_, i) => <div key={i} className="slot"><div className="card back" /></div>)}
    </div>
  )
}
