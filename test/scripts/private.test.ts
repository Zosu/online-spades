/**
 * @file Finding private details. The examples are put together from pieces, so that this file passes its own check.
 */

import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { addedLines, findPrivate } from '../../scripts/lib/private.ts'

// Put together here, so that this file does not trip the check itself.
const ADDRESS = [8, 8, 4, 4].join('.')
const HOST = ['my-real-game', 'duckdns', 'org'].join('.')
const TAILNET = ['my-box', 'ts', 'net'].join('.')
const EMAIL = ['someone', 'gmail.com'].join('@')
const IPV6 = ['2606', '2800', '220', '1', '248', '1893', '25c8', '1946'].join(':')
const KEY = `-----BEGIN ${'OPENSSH'} PRIVATE KEY-----`

test.each([[`ssh ubuntu@${ADDRESS}`, 'public IP address'], [`https://${HOST}/t/ABCDE`, 'real hostname'], [`https://${TAILNET}`, 'real hostname'],
  [`author ${EMAIL}`, 'email address'], [`connect ${IPV6}`, 'public IPv6 address'], [KEY, 'private key'],
  [`ghp_${'a1B2'.repeat(9)}`, 'access token']])('finds %s', (text, kind) =>
  expect(findPrivate(text).map(f => f.kind)).toEqual([kind]))

test.each(['http://127.0.0.1:3000', '10.0.0.5', '192.168.1.20', '172.16.0.1', '0.0.0.0', '203.0.113.9', '198.51.100.1', 'your-name.duckdns.org',
  'your-machine.ts.net', 'git@github.com', 't@example.com', '12345+user@users.noreply.github.com', '2001:db8::1', 'fe80::1', 'fd00::1',
  '09:00:00', 'a::before', 'version 1.2.3', '300.1.2.999', 'Chrome/158.0.0.0', 'the private key is kept elsewhere'])('allows %s', text => expect(findPrivate(text)).toEqual([]))

test('finds extra terms from the private list, whatever their case', () =>
  expect(findPrivate('Call it Secret-Name please', ['secret-name']).map(f => f.kind)).toEqual(['listed private term']))

test('says where, but never repeats the private text', () => {
  const [found] = findPrivate(`first\nsecond ${ADDRESS}`)
  expect(found!.line).toBe(2)
  expect(JSON.stringify(found)).not.toContain(ADDRESS)
})

test('reads only added lines from a diff, with their place in the new file', () => {
  const diff = ['diff --git a/x.md b/x.md', '--- a/x.md', '+++ b/x.md', '@@ -3,1 +3,2 @@', '-old', '+new one', '+++ looks like a header', '@@ -9,0 +11 @@', '+last'].join('\n')
  expect(addedLines(diff)).toEqual([{ file: 'x.md', line: 3, text: 'new one' }, { file: 'x.md', line: 4, text: '++ looks like a header' }, { file: 'x.md', line: 11, text: 'last' }])
})

// The command itself, in a real repository.

let dir: string
/** Runs git in a temporary repository. */
const git = (...args: string[]) => spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8' })
/** Runs the real script there. */
const check = (...args: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, '../../scripts/check-private.ts'), ...args], { cwd: dir, encoding: 'utf8' })
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'spades-private-'))
  git('init', '-q', '-b', 'main')
  writeFileSync(join(dir, 'a b.md'), 'fine\n')
  git('add', '.')
  git('commit', '-qm', 'first')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

test('checks what is staged, not what is merely in the folder', () => {
  writeFileSync(join(dir, 'a b.md'), `fine\n${ADDRESS}\n`)
  expect(check('--staged').status).toBe(0)
  git('add', '.')
  const { status, stderr } = check('--staged')
  expect([status, stderr.includes('a b.md:2'), stderr.includes(ADDRESS)]).toEqual([1, true, false])
})

test('checks every commit in a range, even if a later one removed it', () => {
  writeFileSync(join(dir, 'a b.md'), `${HOST}\n`)
  git('commit', '-qam', 'oops')
  writeFileSync(join(dir, 'a b.md'), 'fine again\n')
  git('commit', '-qam', 'remove it')
  expect(check('--range', 'HEAD~2..HEAD').status).toBe(1)
  expect(check('--all').status).toBe(0)
})

test('an expected problem is one sentence, not a stack trace', () => {
  const { status, stderr } = check('--range', 'no-such-branch..HEAD')
  expect([status, stderr.startsWith('git log failed'), stderr.includes('    at ')]).toEqual([1, true, false])
})

test('explains itself, and refuses unknown options', () => {
  expect(check('--help').stdout).toContain('--staged')
  expect(check('--stagged').status).toBe(2)
})

test('checks commit messages and catches private details in --message and --range', () => {
  const msgFile = join(dir, 'COMMIT_EDITMSG')
  writeFileSync(msgFile, `update docs\n${HOST}\n# ignored comment ${ADDRESS}\n`)
  const msg = check('--message', msgFile)
  expect([msg.status, msg.stderr.includes('commit message:2'), msg.stderr.includes(HOST)]).toEqual([1, true, false])

  writeFileSync(msgFile, `clean message\n# ignored ${ADDRESS}\n`)
  expect(check('--message', msgFile).status).toBe(0)

  writeFileSync(join(dir, 'clean.txt'), 'ok\n')
  git('add', 'clean.txt')
  git('commit', '-qm', `mention ${HOST}`)
  const ranged = check('--range', 'HEAD~1..HEAD')
  expect([ranged.status, ranged.stderr.includes('message:1'), ranged.stderr.includes(HOST)]).toEqual([1, true, false])
})

test('catches staged filenames containing private terms', () => {
  const bad = `${HOST}.md`
  writeFileSync(join(dir, bad), 'clean body\n')
  git('add', bad)
  const { status, stderr } = check('--staged')
  expect([status, stderr.includes('filename'), stderr.includes(HOST)]).toEqual([1, true, false])
})
