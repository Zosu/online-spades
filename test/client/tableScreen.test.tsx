// @vitest-environment jsdom
/**
 * @file The screen for one table, from connecting to showing it.
 */

import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { TableScreen } from '../../src/client/screens/Table.tsx'
import type { TableState } from '../../src/server/table.ts'
import { lobby4, playing } from '../server/driver.ts'
import { seenBy } from './fixtures.ts'

/** Stands in for a WebSocket. Tests decide what it receives. */
class FakeSocket {
  static last: FakeSocket
  onmessage: ((e: { data: string }) => void) | null = null
  onclose: ((e: { code: number }) => void) | null = null
  constructor() { FakeSocket.last = this }
  send() {}
  close() {}
}
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('WebSocket', FakeSocket) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

test.each<[string, () => TableState]>([['lobby', lobby4], ['game', playing]])('a lost connection is announced in the %s', (_, table) => {
  render(<TableScreen code="ABCDE" onSignedOut={async () => {}} />)
  act(() => FakeSocket.last.onmessage!({ data: JSON.stringify({ t: 'view', view: seenBy('ann', table()) }) }))
  expect(screen.queryByText('Connection lost. Reconnecting…')).toBeNull()
  act(() => FakeSocket.last.onclose!({ code: 1006 }))
  expect(screen.getByText('Connection lost. Reconnecting…')).toBeTruthy()
})
