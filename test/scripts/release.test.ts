/**
 * @file Whole releases, using temporary Git repositories and a stand-in for the live site.
 */

import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { Live, LiveDetails, LiveStatus } from '../../scripts/lib/release.ts'
import { release } from '../../scripts/lib/release.ts'
import type { Verification } from '../../scripts/lib/verification.ts'
import { readFacts } from '../../scripts/lib/vm.ts'

// Real Git repositories, with a stand-in for the VM and the public site.

// Starting Git many times is slow on Windows.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

let template: string, first: string, feature: string
let dir: string, work: string, said: string[], updates: number
let status: LiveStatus, details: LiveDetails, outside: string[], verification: Verification | null

/** Runs git in the temporary project, and fails the test if it fails. */
const git = (...args: string[]) => {
  const { status: code, stdout, stderr } = spawnSync('git', args, { cwd: work, encoding: 'utf8' })
  if (code !== 0) throw new Error(stderr)
  return stdout.trim()
}
/** Commits one file and returns the commit. */
const save = (file: string, text: string, message: string) => {
  mkdirSync(join(work, file, '..'), { recursive: true })
  writeFileSync(join(work, file), text)
  git('add', '.')
  git('commit', '-qm', message)
  return git('rev-parse', 'HEAD')
}
/** A full pass for this commit. */
const passedFor = (commit: string): Verification => ({ commit, clean: true, full: true, passed: true, finishedAt: '', steps: [] })

beforeAll(() => {
  template = mkdtempSync(join(tmpdir(), 'spades-release-template-'))
  work = join(template, 'work')
  spawnSync('git', ['init', '-q', '--bare', '-b', 'main', join(template, 'origin.git')])
  spawnSync('git', ['clone', '-q', join(template, 'origin.git'), work])
  // A relative address, so that a copy of both folders still works.
  git('remote', 'set-url', 'origin', '../origin.git')
  git('config', 'user.name', 't')
  git('config', 'user.email', 't@example.com')
  git('config', 'core.autocrlf', 'false')
  git('switch', '-qc', 'main')
  first = save('.gitignore', 'docs/releases.md\n', 'first')
  git('push', '-q', '-u', 'origin', 'main')
  git('switch', '-qc', 'feature')
  feature = save('src/a.ts', '1', 'add a feature')
})
afterAll(() => rmSync(template, { recursive: true, force: true, maxRetries: 5 }))
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'spades-release-'))
  cpSync(template, dir, { recursive: true })
  work = join(dir, 'work')
  verification = passedFor(feature)
  status = { commit: first, stopped: [], connections: 0, host: 'example.test' }
  details = { restarts: '0', backup: 'spades-1.db', integrity: 'ok', buildProcesses: 0 }
  outside = []
  said = []
  updates = 0
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))

const live: Live = {
  status: () => ({ ...status }),
  update: () => {
    if (status.connections > 0) return 'in use'
    updates++
    status.commit = git('rev-parse', 'origin/main')
    return 'updated'
  },
  details: () => details,
  publicProblems: async () => outside,
}
/** Runs a release of the branch `feature`. */
const go = (yes = true, over: Partial<Live> = {}) => release({
  cwd: work, branch: 'feature', yes, live: { ...live, ...over }, verification, say: line => said.push(line), now: () => new Date('2026-12-19T04:05:06Z'),
})
/** The commit that the stand-in for GitHub has on main. */
const pushed = () => git('ls-remote', 'origin', 'refs/heads/main').split('\t')[0]
/** The recorded list of releases. */
const releases = () => readFileSync(join(work, 'docs/releases.md'), 'utf8')

test('without --yes it only checks', async () => {
  const before = pushed()
  expect(await go(false)).toBe(true)
  expect([updates, pushed(), git('branch', '--show-current')]).toEqual([0, before, 'feature'])
  expect(said.join('\n')).toContain('add a feature')
})

test('merges, pushes, updates, checks and records locally', async () => {
  const head = git('rev-parse', 'feature')
  expect(await go()).toBe(true)
  expect([updates, status.commit, git('branch', '--show-current')]).toEqual([1, head, 'main'])
  expect([pushed(), git('status', '--porcelain')]).toEqual([git('rev-parse', 'main'), ''])
  expect(releases()).toMatch(/adds entries below this line -->\n\n## 2026-12-19 04:05 UTC: [0-9a-f]{7}\n[^]*Every check afterwards passed[^]*add a feature/)
  expect(releases() + said.join('\n')).not.toContain('example.test')
})

test.each<[string, () => void]>([
  ['uncommitted changes', () => writeFileSync(join(work, 'src/a.ts'), 'changed')],
  ['verify passed', () => { verification = null }],
  ['verify passed', () => { save('src/b.ts', '2', 'more code') }],
  ['nobody is connected', () => { status.connections = 2 }],
  ['services are running', () => { status.stopped = ['caddy'] }],
  ['version from main', () => { status.commit = git('rev-parse', 'feature') }],
  ['private details', () => { verification = passedFor(save('src/b.ts', `-----BEGIN ${'RSA'} PRIVATE KEY-----`, 'oops')) }],
  ['main matches GitHub', () => { git('switch', '-q', 'main'); save('x', '1', 'not pushed'); git('switch', '-q', 'feature') }],
  ['straight onto main', () => { git('switch', '-q', 'main'); save('x', '1', 'moved on'); git('push', '-q'); git('switch', '-q', 'feature') }],
])('refuses, changing nothing: %s', async (reason, spoil) => {
  spoil()
  const before = pushed()
  expect(await go()).toBe(false)
  expect([updates, pushed()]).toEqual([0, before])
  expect(said.find(l => l.startsWith('NO') && l.includes(reason)), said.join('\n')).toBeTruthy()
})

test('documents can change after verifying', async () => {
  save('docs/HANDOFF.md', 'notes', 'update notes')
  expect(await go()).toBe(true)
})

test('if someone connects at the last moment, running it again carries on', async () => {
  expect(await go(true, { update: () => 'in use' })).toBe(false)
  expect([updates, pushed()]).toEqual([0, git('rev-parse', 'feature')])
  expect(await go()).toBe(true)
  expect(updates).toBe(1)
})

test('a problem afterwards is reported and recorded', async () => {
  outside = ['HTTP does not lead to HTTPS']
  expect(await go()).toBe(false)
  expect(releases()).toContain('**Checks that failed afterwards:** it works from outside')
})

test('releasing again does nothing', async () => {
  await go()
  status.commit = git('rev-parse', 'feature')
  expect(await go()).toBe(true)
  expect(updates).toBe(1)
})

test('files that need copying by hand are pointed out', async () => {
  verification = passedFor(save('deploy/spades.service', 'x', 'change the service'))
  await go(false)
  expect(said.join('\n')).toContain('copy these to the VM by hand, as docs/deploy.md describes: deploy/spades.service')
})

test('detects deploy file drift by hash and warns on database changes', async () => {
  verification = passedFor(save('src/server/db.ts', 'export {}', 'touch db'))
  status.deployHashes = { 'deploy/spades.service': '0'.repeat(64) }
  mkdirSync(join(work, 'deploy'), { recursive: true })
  writeFileSync(join(work, 'deploy/spades.service'), '[Unit]\n')
  expect(await go(false)).toBe(true)
  const out = said.join('\n')
  expect(out).toContain('deploy/spades.service')
  expect(out).toContain('src/server/db.ts changed')
})

test('checks backup freshness and active timers after updating', async () => {
  const staleEpoch = Math.floor(new Date('2026-12-19T03:00:00Z').getTime() / 1000)
  details = { ...details, backupEpoch: staleEpoch, timersStopped: ['spades-backup.timer'] }
  expect(await go()).toBe(false)
  const out = said.join('\n')
  expect(out).toContain('a fresh backup was made')
  expect(out).toContain('spades-backup.timer not active')
})

test('reads facts from the VM and ignores other output', () =>
  expect(readFacts('Welcome!\ncommit=abc\nhost=a=b\r\nWarning: x=y z\n')).toEqual({ commit: 'abc', host: 'a=b' }))
