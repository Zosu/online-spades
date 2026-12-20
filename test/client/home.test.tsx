// @vitest-environment jsdom
/**
 * @file The pages outside a table: welcome, home and profile. Requests to the server are faked.
 */

import { PRESETS } from '../../src/shared/face.ts'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { App } from '../../src/client/App.tsx'

const stats = { games: 4, wins: 3, contracts: 10, contractsMade: 8, nils: 2, nilsMade: 1, blindNils: 0, blindNilsMade: 0, hands: 20, bags: 30, best: 540, worst: -20 }
const me = { profile: { id: 'a', name: 'Ann', face: PRESETS[1], code: 'ABCD2345' }, stats, tables: [{ code: 'QWERT', phase: 'playing' }] }
let signedIn = true
const calls: [string, string, unknown][] = []
const replies: Record<string, () => [number, unknown]> = {}

vi.mock('../../src/client/screens/Table.tsx', () => ({ TableScreen: ({ code }: { code: string }) => <p>At table {code}</p> }))

beforeEach(() => {
  signedIn = true
  calls.length = 0
  for (const key of Object.keys(replies)) delete replies[key]
  history.replaceState(null, '', '/')
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    const route = `${init.method ?? 'GET'} ${path}`
    calls.push([init.method ?? 'GET', path, init.body ? JSON.parse(String(init.body)) : undefined])
    const [status, body] = replies[route]?.()
      ?? (route === 'GET /api/me' ? (signedIn ? [200, me] : [401, {}]) : (signedIn = true, [200, { ...me, code: 'NEWTB' }]))
    return new Response(JSON.stringify(body), { status })
  })
})
/** Shows the app, and returns a user to act with. */
const show = () => { render(<App />); return userEvent.setup() }

test('a new visitor picks a name and face, then sees the home page', async () => {
  signedIn = false
  const user = show()
  await user.type(await screen.findByLabelText('Your name'), 'Ann')
  await user.click(screen.getByRole('radio', { name: 'Face 3' }))
  await user.click(screen.getByRole('button', { name: 'Continue' }))
  expect(await screen.findByRole('button', { name: 'Create a table' })).toBeTruthy()
  expect(calls).toContainEqual(['POST', '/api/profile', { name: 'Ann', face: PRESETS[2] }])
})

test('a new visitor can customize a face before starting', async () => {
  signedIn = false
  const user = show()
  await user.type(await screen.findByLabelText('Your name'), 'Ann')
  await user.click(screen.getByRole('radio', { name: 'Face 3' }))
  await user.click(screen.getByRole('button', { name: 'Customize' }))
  await user.click(screen.getByRole('tab', { name: 'Eyes' }))
  await user.click(screen.getByRole('radio', { name: 'Eye patch' }))
  await user.click(screen.getByRole('button', { name: 'Continue' }))
  expect(calls).toContainEqual(['POST', '/api/profile', { name: 'Ann', face: { ...PRESETS[2], eyes: 'patch' } }])
})

test('a saved face is sent from the profile page', async () => {
  history.replaceState(null, '', '/profile')
  const user = show()
  await user.click(await screen.findByRole('tab', { name: 'Mouth' }))
  await user.click(screen.getByRole('radio', { name: 'Frown' }))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(calls).toContainEqual(['PATCH', '/api/profile', { name: 'Ann', face: { ...PRESETS[1], mouth: 'frown' } }])
})

test('a returning player can use their player code, and hears if it is wrong', async () => {
  signedIn = false
  replies['POST /api/profile/claim'] = () => [404, {}]
  const user = show()
  await user.click(await screen.findByRole('button', { name: 'I have a player code' }))
  await user.type(screen.getByLabelText('Player code'), 'abcd-2345')
  await user.click(screen.getByRole('button', { name: 'Continue' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/doesn.t match/)
  delete replies['POST /api/profile/claim']
  await user.click(screen.getByRole('button', { name: 'Continue' }))
  expect(await screen.findByRole('button', { name: 'Create a table' })).toBeTruthy()
})

test('a table link asks for a profile first, then continues to the table', async () => {
  signedIn = false
  history.replaceState(null, '', '/t/ABCDE')
  const user = show()
  await user.type(await screen.findByLabelText('Your name'), 'Ann')
  await user.click(screen.getByRole('button', { name: 'Continue' }))
  expect(await screen.findByText('At table ABCDE')).toBeTruthy()
})

test.each(['qwe rt', 'QWERT', 'https://spades.example/t/QWERT'])('joins with the code typed as %j', async typed => {
  const user = show()
  await user.type(await screen.findByLabelText('Table code'), typed)
  await user.click(screen.getByRole('button', { name: 'Join' }))
  expect(await screen.findByText('At table QWERT')).toBeTruthy()
  expect(location.pathname).toBe('/t/QWERT')
})

test('a code of the wrong length is not sent', async () => {
  const user = show()
  await user.type(await screen.findByLabelText('Table code'), 'QWE')
  await user.click(screen.getByRole('button', { name: 'Join' }))
  expect(screen.getByRole('alert').textContent).toContain('5 letters')
})

test('creates a table, and lists tables where I hold a seat', async () => {
  const user = show()
  expect((await screen.findByRole('link', { name: /QWERT/ })).getAttribute('href')).toBe('/t/QWERT')
  await user.click(screen.getByRole('button', { name: 'Create a table' }))
  expect(await screen.findByText('At table NEWTB')).toBeTruthy()
})

test('a connection problem at the start can be retried', async () => {
  replies['GET /api/me'] = () => { throw new TypeError('offline') }
  const user = show()
  const retry = await screen.findByRole('button', { name: 'Try again' })
  delete replies['GET /api/me']
  await user.click(retry)
  expect(await screen.findByRole('button', { name: 'Create a table' })).toBeTruthy()
})

test('the profile shows the code, a warning and statistics, and confirms before replacing the code', async () => {
  history.replaceState(null, '', '/profile')
  replies['POST /api/profile/code'] = () => [200, { code: 'WXYZ6789' }]
  const user = show()
  expect(await screen.findByText('ABCD-2345')).toBeTruthy()
  expect(screen.getByText(/can.t be recovered/)).toBeTruthy()
  expect(screen.getByRole('row', { name: /Win rate 75%/ })).toBeTruthy()
  expect(screen.getByRole('row', { name: /Nil bids made 1 of 2/ })).toBeTruthy()
  expect(screen.getByRole('row', { name: /Average bags per hand 1\.5/ })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Get a new code' }))
  expect(calls.some(c => c[1] === '/api/profile/code')).toBe(false)
  await user.click(screen.getByRole('button', { name: 'Replace code' }))
  await waitFor(() => expect(screen.getByText('WXYZ-6789')).toBeTruthy())
})

test('a device with the wrong profile can switch to another player code', async () => {
  history.replaceState(null, '', '/profile')
  const user = show()
  await user.click(await screen.findByRole('button', { name: 'Use a different player code' }))
  await user.type(screen.getByLabelText('Player code'), 'WXYZ6789')
  replies['GET /api/me'] = () => [200, { ...me, profile: { id: 'b', name: 'Beth', face: PRESETS[4], code: 'WXYZ6789' } }]
  await user.click(screen.getByRole('button', { name: 'Switch' }))
  expect(calls).toContainEqual(['POST', '/api/profile/claim', { code: 'WXYZ6789' }])
  expect(await screen.findByText('WXYZ-6789')).toBeTruthy()
  expect(screen.getByLabelText<HTMLInputElement>('Your name').value).toBe('Beth')
})

test('a brief network problem does not replace the page you are on', async () => {
  const user = show()
  await user.type(await screen.findByLabelText('Table code'), 'QWERT')
  replies['GET /api/me'] = () => { throw new TypeError('offline') }
  await user.click(screen.getByRole('button', { name: 'Join' }))
  await new Promise(done => setTimeout(done, 50))
  expect(screen.getByText('At table QWERT')).toBeTruthy()
})

test('the rules can be read without a profile', async () => {
  signedIn = false
  history.replaceState(null, '', '/rules')
  show()
  expect(await screen.findByRole('heading', { name: 'How to play' })).toBeTruthy()
})
