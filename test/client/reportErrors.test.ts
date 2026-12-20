// @vitest-environment jsdom
/**
 * @file Reporting browser crashes to the server.
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { reportErrors } from '../../src/client/reportErrors.ts'

const fetch_ = vi.fn((_url: string, _options: RequestInit) => Promise.reject(new Error('offline')))
let stop: () => void
beforeEach(() => { vi.stubGlobal('fetch', fetch_); fetch_.mockClear(); stop = reportErrors() })
afterEach(() => { stop(); vi.unstubAllGlobals() })

/** The reports sent so far. */
const sent = () => fetch_.mock.calls.map(([url, o]) => ({ url, ...JSON.parse(o.body as string) }))
/** Makes the page report an error. */
const crash = (error: unknown) => window.dispatchEvent(new ErrorEvent('error', { error, message: 'plain', cancelable: true }))

test('tells the server about a crash', () => {
  const error = new Error('x is undefined')
  crash(error)
  expect(sent()).toEqual([{ url: '/api/client-error', message: 'Error: x is undefined', stack: error.stack!.slice(0, 2000), page: location.pathname }])
})

test('reports failed promises and errors without details', () => {
  window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: 'nope' }))
  crash(null)
  expect(sent().map(s => s.message)).toEqual(['nope', 'plain'])
})

test('keeps reports small and sends at most five', () => {
  for (let i = 0; i < 8; i++) crash(new Error('y'.repeat(9000)))
  expect(sent()).toHaveLength(5)
  expect([sent()[0].message.length, sent()[0].stack.length]).toEqual([500, 2000])
})
