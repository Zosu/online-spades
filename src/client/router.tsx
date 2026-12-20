/**
 * @file A minimal router: the current address, links, and moving between pages without reloading.
 */

import type { AnchorHTMLAttributes, MouseEvent } from 'react'
import { useSyncExternalStore } from 'react'
import { createStore } from './store.ts'

const path = createStore(location.pathname)
window.addEventListener('popstate', () => path.set(location.pathname))

/** The current path. The component is drawn again when it changes. */
export function usePath(): string {
  return useSyncExternalStore(path.subscribe, () => location.pathname)
}

/** Goes to another page of the app. */
export function navigate(to: string) {
  if (to !== location.pathname) history.pushState(null, '', to)
  path.set(to)
}

/** A link within the app. Opening it in a new tab still works as usual. */
export function Link({ href, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  /** Handles an ordinary click here, and leaves clicks that open a new tab to the browser. */
  const follow = (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    navigate(href)
  }
  return <a href={href} onClick={follow} {...rest} />
}
