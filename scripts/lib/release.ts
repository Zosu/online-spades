/**
 * @file The steps of a release, in order: check, merge, push, update, check again, record.
 *
 * Everything outside the project's folder goes through the `Live` interface, so the tests in
 * `test/scripts/release.test.ts` can run a whole release without touching the real site.
 *
 * It can be run again after stopping partway. A branch that is already merged is not merged twice.
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { privateInRange } from '../check-private.ts'
import { git, Problem } from './cli.ts'
import type { Verification } from './verification.ts'
import { covers, isDocument } from './verification.ts'

/** What the VM says about itself. */
export interface LiveStatus {
  commit: string
  /** Services that should be running but are not. */
  stopped: string[]
  connections: number
  /** The public hostname. Never print it or write it to a file. */
  host: string
  /** Optional SHA-256 hashes of live systemd/Caddy/apt config files, keyed by repo-relative path. */
  deployHashes?: Record<string, string>
}
/** Signs of trouble to look for after an update. */
export interface LiveDetails {
  restarts: string
  backup: string
  integrity: string
  buildProcesses: number
  /** Optional Unix timestamp (seconds) of the newest backup file. */
  backupEpoch?: number
  /** Optional contents of `/opt/spades/dist/build-id.txt`. */
  buildId?: string
  /** Optional timers that should be active but are not. */
  timersStopped?: string[]
}

/** Everything that happens outside this computer's copy of the project, so that tests can stand in for it. */
export interface Live {
  status(): LiveStatus
  /** Updates only if nobody is connected at that moment. */
  update(): 'updated' | 'in use'
  details(): LiveDetails
  /** Looks at the site from outside. Returns what is wrong. */
  publicProblems(host: string, expectedBuildId?: string): Promise<string[]>
}

/** What a release needs to know. */
export interface Options {
  cwd: string
  branch: string
  /** Without this, only checks. */
  yes: boolean
  live: Live
  verification: Verification | null
  say: (line: string) => void
  now?: () => Date
}

/** The list of past releases, which this script writes. */
const RELEASES = 'docs/releases.md'
/** New entries go straight below this line. */
export const MARKER = '<!-- npm run release adds entries below this line -->'
/** Changes here do not reach the VM by updating the site. */
const NEEDS_COPYING = /^deploy\/(?:.*\.(?:service|timer)|Caddyfile|spades-auto-updates)$/
/** Deploy files whose live VM copies are compared by SHA-256 hash. */
export const DEPLOY_TARGETS: readonly { repo: string; live: string }[] = [
  { repo: 'deploy/spades.service', live: '/etc/systemd/system/spades.service' },
  { repo: 'deploy/spades-backup.service', live: '/etc/systemd/system/spades-backup.service' },
  { repo: 'deploy/spades-backup.timer', live: '/etc/systemd/system/spades-backup.timer' },
  { repo: 'deploy/spades-node-check.service', live: '/etc/systemd/system/spades-node-check.service' },
  { repo: 'deploy/spades-node-check.timer', live: '/etc/systemd/system/spades-node-check.timer' },
  { repo: 'deploy/Caddyfile', live: '/etc/caddy/Caddyfile' },
  { repo: 'deploy/spades-auto-updates', live: '/etc/apt/apt.conf.d/spades-auto-updates' },
]
/** Maximum allowed age of the newest backup after an update runs. */
const MAX_BACKUP_AGE_SECONDS = 10 * 60

/** Repo files under `DEPLOY_TARGETS` whose normalized SHA-256 differs from the VM copy. */
function driftedDeployFiles(cwd: string, remote: Record<string, string> | undefined): string[] {
  if (!remote) return []
  return DEPLOY_TARGETS.flatMap(({ repo }) => {
    const file = join(cwd, repo)
    const remoteHash = remote[repo]
    if (!existsSync(file) || !remoteHash) return []
    const localHash = createHash('sha256').update(readFileSync(file, 'utf8').replaceAll('\r\n', '\n')).digest('hex')
    return localHash === remoteHash ? [] : [repo]
  })
}

/** Releases a branch: merge, push, update the site, check it, record it. Returns whether all went well. */
export async function release({ cwd, branch, yes, live, verification, say, now = () => new Date() }: Options): Promise<boolean> {
  /** Runs git in the project. */
  const run = (...args: string[]) => git(cwd, ...args)
  const problems: string[] = []
  /** Prints the result of one check and remembers it if it failed. A falsy `problem` means it passed. */
  const check = (what: string, problem: string | null | false) => {
    say(`${problem ? 'NO ' : 'ok '} ${what}${problem ? `: ${problem}` : ''}`)
    if (problem) problems.push(what)
  }

  say('Checking this computer')
  check('no uncommitted changes', run('status', '--porcelain', '--untracked-files=no') !== '' && 'commit or undo them first')
  run('fetch', '--quiet', 'origin')
  /** The commit a branch points at, or null if there is no such branch. */
  const commitOf = (name: string) => { try { return run('rev-parse', '--verify', '--quiet', `refs/${name}^{commit}`) } catch { return null } }
  const tip = commitOf(`heads/${branch}`)
  const main = commitOf('heads/main')
  const pushed = commitOf('remotes/origin/main')
  check(`the branch ${branch} exists`, !tip && 'no such local branch')
  check('main matches GitHub', main !== pushed && 'pull or push main first')
  if (!tip || !main || main !== pushed) return stop()
  const base = run('merge-base', main, tip)
  /** True after an earlier run merged the branch but could not finish. */
  const merged = base === tip
  const head = merged ? main : tip
  check(merged ? 'the branch is already in main' : 'the branch can go straight onto main', !merged && base !== main && `main has moved on; rebase ${branch} onto it and verify again`)
  const changed = verification && commitOfAny(run, verification.commit) ? run('diff', '--name-only', verification.commit, head).split('\n').filter(Boolean) : ['(unknown commit)']
  check('npm run verify passed for this code', covers(verification, head, changed))
  const secrets = merged ? [] : privateInRange(cwd, `${main}..${head}`)
  check('no private details in the new commits', secrets.length > 0 && secrets.join('; '))

  say('\nChecking the live site')
  const before = live.status()
  check('the services are running', before.stopped.length > 0 && `${before.stopped.join(' and ')} not running`)
  const known = commitOfAny(run, before.commit)
  check('it runs a version from main', !(known && run('merge-base', before.commit, main) === before.commit) && `it runs ${before.commit.slice(0, 7)}, which is not in main`)
  check('nobody is connected', before.connections > 0 && `${before.connections} open connections. Wait until they leave. A page closed moments ago can count for two minutes`)
  if (problems.length > 0) return stop()

  const differs = run('diff', '--name-only', before.commit, head).split('\n').filter(Boolean)
  if (merged && differs.every(isDocument)) {
    say('\nThe live site already has all of this. Nothing to do.')
    return true
  }
  const commits = run('log', '--reverse', '--format=%h %s', `${before.commit}..${head}`).split('\n').filter(Boolean)
  const byHand = [...new Set([...differs.filter(f => NEEDS_COPYING.test(f)), ...driftedDeployFiles(cwd, before.deployHashes)])]
  say(`\nFrom ${before.commit.slice(0, 7)} to ${head.slice(0, 7)}, ${commits.length} commits:`)
  commits.forEach(c => say(`  ${c}`))
  if (differs.includes('src/server/db.ts')) say('\nNote: src/server/db.ts changed. Double-check migration and rollback compatibility before releasing.')
  if (byHand.length > 0) say(`\nAfterwards, copy these to the VM by hand, as docs/deploy.md describes: ${byHand.join(', ')}`)
  if (!yes) {
    say('\nReady. Nothing has been changed. To release, run the same command again with --yes.')
    return true
  }

  say('\nReleasing')
  run('switch', '--quiet', 'main')
  if (!merged) {
    run('merge', '--quiet', '--ff-only', head)
    run('push', '--quiet', 'origin', 'main')
    say('ok  merged into main and pushed')
  }
  const started = now().getTime()
  if (live.update() === 'in use') {
    say('NO  someone connected just now, so the site was not updated. Run this again once they leave: it carries on from here.')
    return false
  }
  const seconds = Math.round((now().getTime() - started) / 1000)
  say(`ok  updated in ${seconds} seconds`)

  say('\nChecking the result')
  const after = live.status()
  const details = live.details()
  check('it runs the new version', after.commit !== head && `it runs ${after.commit.slice(0, 7)}`)
  check('the services are running', after.stopped.length > 0 && `${after.stopped.join(' and ')} not running`)
  check('it started without crashing', details.restarts !== '0' && `restarted ${details.restarts} times`)
  check('the database is intact', details.integrity !== 'ok' && details.integrity)
  const backupAge = details.backupEpoch === undefined ? null : Math.floor(now().getTime() / 1000) - details.backupEpoch
  check('a fresh backup was made', !details.backup ? 'none found'
    : backupAge !== null && backupAge > MAX_BACKUP_AGE_SECONDS ? `newest backup is ${Math.round(backupAge / 60)}m old` : false)
  if (details.timersStopped !== undefined) {
    check('the timers are active', details.timersStopped.length > 0 && `${details.timersStopped.join(' and ')} not active`)
  }
  check('the build left nothing running', details.buildProcesses > 0 && `${details.buildProcesses} processes`)
  const outside = await live.publicProblems(after.host, details.buildId)
  check('it works from outside', outside.length > 0 && outside.join('; '))

  record(cwd, entry({ when: now(), from: before.commit, to: head, commits, seconds, backup: details.backup, problems }))
  say(`ok  recorded locally in ${RELEASES}`)
  if (problems.length > 0) say('\nThe site was updated, but something is wrong. See docs/deploy.md, "When something is wrong".')
  else say(`\nReleased. Still to do by hand: play a hand on the live site, and update docs/HANDOFF.md.`)
  return problems.length === 0

  /** Ends the release before anything has been changed. */
  function stop(): false {
    say('\nStopped. Nothing has been changed.')
    return false
  }
}

/** Whether this is a commit that exists in the local copy. */
function commitOfAny(run: (...args: string[]) => string, commit: string): boolean {
  if (!/^[0-9a-f]{7,40}$/.test(commit)) return false
  try { run('cat-file', '-e', `${commit}^{commit}`); return true } catch { return false }
}

/** The text recorded for one release. */
function entry(r: { when: Date; from: string; to: string; commits: string[]; seconds: number; backup: string; problems: string[] }): string {
  return [
    `## ${r.when.toISOString().slice(0, 16).replace('T', ' ')} UTC: ${r.to.slice(0, 7)}`, '',
    `From ${r.from.slice(0, 7)}. Took ${r.seconds} seconds. Backup: \`${r.backup || 'none found'}\`.`,
    r.problems.length === 0 ? 'Every check afterwards passed.' : `**Checks that failed afterwards:** ${r.problems.join('; ')}.`, '',
    ...r.commits.map(c => `- ${c}`), '',
  ].join('\n')
}

/** Adds an entry at the top of the local list of releases (ignored by Git). */
function record(cwd: string, text: string): void {
  const file = join(cwd, RELEASES)
  const initial = `# Releases\n\nLocal release log (ignored by Git).\n\n${MARKER}\n`
  const old = existsSync(file) ? readFileSync(file, 'utf8') : initial
  if (!old.includes(MARKER)) throw new Problem(`${RELEASES} has lost its marker line: ${MARKER}`)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, old.replace(MARKER, () => `${MARKER}\n\n${text.trimEnd()}`))
}
