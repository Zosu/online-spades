/**
 * @file Command: runs every automatic check and records whether they passed.
 *
 * `npm run release` refuses to release code without a full pass recorded here. The order matters: browser
 * tests become unreliable when other heavy work runs beside them. Run it with --help for usage, or see
 * docs/testing.md.
 */

import { spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { git, packageCommand, positiveInteger, Problem, readOptions, ROOT, runMain, runNode, VERIFY_DIR } from './lib/cli.ts'
import { findBash } from './lib/doctor.ts'
import type { Step } from './lib/verification.ts'
import { saveVerification, shards } from './lib/verification.ts'

const HELP = `
Runs every check, in an order that keeps them dependable, and says whether all passed.

  npm run verify                          everything, about 15 minutes
  npm run verify:quick                    type check, unit tests and build, under a minute
  node scripts/verify.ts --games 1000     everything, with fewer simulated games than the usual 5000

1. Type check, unit tests and build, together. If one fails, it stops there.
2. Browser tests: Chromium and WebKit, then Firefox. Never together, because load makes them unreliable.
3. Simulated games between bots, split across processes.

Full output is kept in .verify, one file per step. The result is saved there too, for npm run release.
A release needs a full pass, with the usual number of games, on committed code.
Exit code: 0 if everything passed, 1 if not, 2 if the command was used wrongly.
`

/** Simulated games in a full run. Fewer than this does not count for a release. */
const USUAL_GAMES = 5000
/** Folders whose files affect the tests. Anything new here must be committed for a result to count. */
const CODE = ['src', 'test', 'deploy', 'public', 'scripts']
/** A second copy of the browsers, used only when the usual Firefox can't start. */
const BROWSER_COPY = join(ROOT, '.superpowers', 'browsers')

/** How a step went, with a short result to print. */
type Outcome = { passed: boolean; detail: string }

/**
 * Runs one step, timing it and printing a line with the result.
 *
 * @param run Does the work, writing its full output to the log file it is given.
 */
async function step(name: string, run: (log: string) => Promise<Outcome>): Promise<Step> {
  const log = join(VERIFY_DIR, `${name.toLowerCase().replace(/[^a-z]+/g, '-')}.log`)
  const started = performance.now()
  const { passed, detail } = await run(log)
  const seconds = Math.round((performance.now() - started) / 1000)
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name.padEnd(20)} ${String(seconds).padStart(4)}s  ${detail}${passed ? '' : `\n      See ${log}`}`)
  return { name, passed, seconds, detail }
}

/** Runs a Node program, taking a short result from its output. */
const program = (args: string[], summary?: RegExp, env?: NodeJS.ProcessEnv) => async (log: string): Promise<Outcome> => {
  const { code, output } = await runNode(args, log, env)
  const plain = output.replace(/\u001b\[[0-9;]*m/g, '')
  return { passed: code === 0, detail: summary ? [...plain.matchAll(summary)].map(m => m[1]!.trim()).join(', ') || 'no result printed' : '' }
}

/** Where to find Firefox. Inside the Claude app the normal one can't start, so a copy may be used instead. */
async function firefoxFolder(log: string): Promise<NodeJS.ProcessEnv> {
  const tryIt = "import('@playwright/test').then(async p => { await (await p.firefox.launch()).close() }).catch(() => process.exit(1))"
  /** Whether Firefox starts with these environment variables. */
  const starts = async (env: NodeJS.ProcessEnv) => (await runNode(['--input-type=module', '-e', tryIt], log, env)).code === 0
  if (await starts({})) return {}
  const copy = { PLAYWRIGHT_BROWSERS_PATH: BROWSER_COPY }
  return existsSync(BROWSER_COPY) && await starts(copy) ? copy : {}
}

/** A step that runs the browser tests in the browsers named, including failing test titles on failure. */
const playwright = (browsers: string[], env?: NodeJS.ProcessEnv) => async (log: string): Promise<Outcome> => {
  const { code, output } = await runNode(
    [packageCommand('@playwright/test', 'playwright'), 'test', '--trace', 'off', ...browsers.map(b => `--project=${b}`)], log, env,
  )
  const plain = output.replace(/\u001b\[[0-9;]*m/g, '')
  const counts = [...plain.matchAll(/^\s+(\d+ (?:passed|failed|flaky|skipped|did not run)\b)/gm)].map(m => m[1]!.trim()).join(', ') || 'no result printed'
  const failed = code === 0 ? [] : [...plain.matchAll(/^\s+\d+\) \[([^\]]+)\] › (.+)$/gm)].map(m => `[${m[1]}] ${m[2]}`).slice(0, 5)
  return { passed: code === 0, detail: failed.length ? `${counts} (${failed.join('; ')})` : counts }
}

/** Checks shell syntax (`bash -n`) for deploy scripts and Git hooks when bash is available. */
async function shellSyntax(log: string): Promise<Outcome> {
  const bash = findBash()
  if (spawnSync(bash, ['-c', 'true']).status !== 0) {
    writeFileSync(log, 'bash not available; skipped shell syntax check.\n')
    return { passed: true, detail: 'skipped (bash not found)' }
  }
  const files = ['deploy/build.sh', 'deploy/update.sh', '.githooks/pre-commit', '.githooks/commit-msg'].filter(f => existsSync(join(ROOT, f)))
  const lines: string[] = []
  let ok = true
  for (const file of files) {
    const res = spawnSync(bash, ['-n', join(ROOT, file)], { encoding: 'utf8' })
    lines.push(`${res.status === 0 ? 'ok' : 'FAIL'} ${file}${res.stderr ? `: ${res.stderr.trim()}` : ''}`)
    if (res.status !== 0) ok = false
  }
  writeFileSync(log, `${lines.join('\n')}\n`)
  return { passed: ok, detail: ok ? `${files.length} scripts ok` : 'syntax error' }
}

/** Plays simulated games in several processes at once. It passes only if every game was accounted for. */
async function simulate(games: number, log: string): Promise<Outcome> {
  const processes = Math.max(1, Math.min(8, Math.floor(availableParallelism() / 2)))
  const runs = await Promise.all(shards(games, processes).map(({ seed, games: n }) =>
    runNode(['test/sim/run.ts', '--mixed', '--games', String(n), '--seed', String(seed)], log.replace('.log', `-${seed}.log`))))
  const played = runs.reduce((sum, r) => sum + Number(/^(\d+) games, \d+ hands, no rule broken/m.exec(r.output)?.[1] ?? 0), 0)
  const passed = runs.every(r => r.code === 0) && played === games
  return { passed, detail: passed ? `${games} games, no rule broken` : `only ${played} of ${games} games were clean` }
}

/** Only one verification at a time: a second would replace the built site under the first one's tests. */
function lock(): () => void {
  const file = join(VERIFY_DIR, 'running')
  mkdirSync(VERIFY_DIR, { recursive: true })
  if (existsSync(file)) {
    const pid = Number(readFileSync(file, 'utf8'))
    let alive = true
    try { process.kill(pid, 0) } catch { alive = false }
    if (alive) throw new Problem(`Another verification is running (process ${pid}). Wait for it to finish.`)
    rmSync(file)
  }
  const handle = openSync(file, 'wx')
  writeSync(handle, String(process.pid))
  closeSync(handle)
  return () => rmSync(file, { force: true })
}

/** The commit being tested, and whether the files are exactly that. */
function codeState(): { commit: string; clean: boolean; state: string } {
  const changed = git(ROOT, 'status', '--porcelain', '--untracked-files=no')
  const added = git(ROOT, 'ls-files', '--others', '--exclude-standard', '--', ...CODE)
  const commit = git(ROOT, 'rev-parse', 'HEAD')
  return { commit, clean: !changed && !added, state: [commit, changed, added, git(ROOT, 'diff', 'HEAD')].join('\n') }
}

/** Runs the steps and saves the result. Code that changes meanwhile makes the result invalid. */
async function main(): Promise<number> {
  const { values } = readOptions(HELP, { quick: { type: 'boolean' }, games: { type: 'string', default: String(USUAL_GAMES) } })
  const games = positiveInteger('games', values.games as string)
  const quick = Boolean(values.quick)
  const unlock = lock()
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { unlock(); process.exit(130) })
  try {
    const before = codeState()
    const steps = await Promise.all([
      step('Type check', program([packageCommand('typescript', 'tsc'), '--noEmit'])),
      step('Unit tests', program([packageCommand('vitest', 'vitest'), 'run'], /^\s+Tests\s+(.+)$/gm)),
      step('Build', program([packageCommand('vite', 'vite'), 'build'])),
      step('Private details', program(['scripts/check-private.ts', '--all'])),
      step('Shell syntax', shellSyntax),
    ])
    if (!quick && steps.every(s => s.passed)) {
      steps.push(await step('Chromium and WebKit', playwright(['chromium', 'webkit'])))
      steps.push(await step('Firefox', async log => playwright(['firefox'], await firefoxFolder(log))(log)))
      steps.push(await step('Simulated games', log => simulate(games, log)))
    }
    const after = codeState()
    const unchanged = after.state === before.state
    const passed = steps.every(s => s.passed) && unchanged
    const full = !quick && games >= USUAL_GAMES
    saveVerification(VERIFY_DIR, { commit: before.commit, clean: before.clean, full, passed, finishedAt: new Date().toISOString(), steps })
    if (!unchanged) console.log('\nThe code changed while it was being tested, so this result does not count.')
    console.log(`\n${passed ? 'Everything passed' : 'Not everything passed'} for ${before.commit.slice(0, 7)}${before.clean ? '' : ' with uncommitted changes'}.`)
    if (passed && !(full && before.clean)) console.log('This is not enough for a release, which needs a full pass on committed code.')
    return passed ? 0 : 1
  } finally {
    unlock()
  }
}

if (import.meta.main) await runMain(main)
