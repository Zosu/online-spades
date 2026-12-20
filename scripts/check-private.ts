/**
 * @file Command: stops private details such as the server's address from being committed.
 *
 * The Git hook in `.githooks/pre-commit` runs it before every commit, and the release script runs it on
 * the commits it is about to publish. What counts as private is in `lib/private.ts`.
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { git, readOptions, runMain, UsageError } from './lib/cli.ts'
import type { AddedLine } from './lib/private.ts'
import { addedLines, findPrivate } from './lib/private.ts'

const HELP = `
Looks for private details that must never be committed: the server's address, its real
hostname, private keys and access tokens. It says where they are without repeating them.

  node scripts/check-private.ts --staged          what is about to be committed (the Git hook runs this)
  node scripts/check-private.ts --message FILE    a commit message file (the commit-msg hook runs this)
  node scripts/check-private.ts --range A..B      everything added by any commit in a range (and messages)
  node scripts/check-private.ts --all             every file in Git

To look for anything else, list it in a file called .private-terms, one per line. Git ignores that file.
Exit code: 0 if nothing was found, 1 if something was, 2 if the command was used wrongly.
`

/** Options that make Git print only added lines, in a form `addedLines` can read. */
const DIFF = ['--unified=0', '--no-color', '--no-ext-diff', '--text', '--diff-filter=d']

/** The private details in commit messages within a range, as "commit <short>:line: kind". */
export function privateInMessages(cwd: string, range: string): string[] {
  const raw = git(cwd, 'log', '--format=%x1e%h%x1f%B', range)
  const lines: AddedLine[] = []
  for (const record of raw.split('\x1e').filter(Boolean)) {
    const sep = record.indexOf('\x1f')
    if (sep === -1) continue
    const short = record.slice(0, sep)
    const body = record.slice(sep + 1)
    body.split(/\r?\n/).forEach((text, i) => lines.push({ file: `commit ${short} message`, line: i + 1, text }))
  }
  return report(cwd, lines)
}

/** The private details added in a range of commits (diffs and commit messages), as "file:line: kind". Used by the release script too. */
export function privateInRange(cwd: string, range: string): string[] {
  const inDiff = report(cwd, addedLines(git(cwd, '-c', 'core.quotePath=false', 'log', '--patch', '--format=', ...DIFF, range)))
  const inMessages = privateInMessages(cwd, range)
  return [...new Set([...inDiff, ...inMessages])]
}

/** Staged file paths as pseudo-lines so filenames containing private terms are caught without repeating them. */
function stagedPaths(cwd: string): AddedLine[] {
  return git(cwd, '-c', 'core.quotePath=false', 'diff', '--cached', '--name-only', '-z', '--diff-filter=d')
    .split('\0').filter(Boolean).map((text, i) => ({ file: `staged filename #${i + 1}`, line: 1, text }))
}

/** Non-comment lines of a commit message file. */
function messageLines(file: string): AddedLine[] {
  return readFileSync(file, 'utf8').split(/\r?\n/).flatMap((text, i) => (text.startsWith('#') ? [] : [{ file: 'commit message', line: i + 1, text }]))
}

/**
 * Searches lines for private details, including the terms listed in `.private-terms`.
 *
 * @returns Each finding as "file:line: kind", without the private text itself.
 */
function report(cwd: string, lines: readonly AddedLine[]): string[] {
  const list = join(cwd, '.private-terms')
  const terms = existsSync(list) ? readFileSync(list, 'utf8').split(/\r?\n/).map(t => t.trim()).filter(Boolean) : []
  return [...new Set(lines.flatMap(({ file, line, text }) => findPrivate(text, terms).map(({ kind }) => `${file}:${line}: ${kind}`)))]
}

/** Every line of every text file in Git, as it is on disk. */
function everyLine(cwd: string): AddedLine[] {
  return git(cwd, 'ls-files', '-z').split('\0').filter(Boolean).filter(file => existsSync(join(cwd, file))).flatMap(file => {
    const content = readFileSync(join(cwd, file))
    // Pictures and other binary files.
    if (content.includes(0)) return []
    return content.toString('utf8').split('\n').map((text, i) => ({ file, line: i + 1, text }))
  })
}

/** Checks what the options ask for. Returns 1 if anything private was found. */
function main(): number {
  const { values } = readOptions(HELP, {
    staged: { type: 'boolean' }, message: { type: 'string' }, range: { type: 'string' }, all: { type: 'boolean' },
  })
  if ([values.staged, values.message, values.range, values.all].filter(Boolean).length !== 1) {
    throw new UsageError('Choose one of --staged, --message, --range or --all.')
  }
  const cwd = git(process.cwd(), 'rev-parse', '--show-toplevel')
  const found = values.range ? privateInRange(cwd, values.range as string)
    : values.message ? report(cwd, messageLines(values.message as string))
      : values.all ? report(cwd, everyLine(cwd))
        : report(cwd, [...addedLines(git(cwd, '-c', 'core.quotePath=false', 'diff', '--cached', ...DIFF)), ...stagedPaths(cwd)])
  if (found.length === 0) return 0
  console.error(`Private details found. They must not be committed:\n${found.map(f => `  ${f}`).join('\n')}`)
  return 1
}

if (import.meta.main) await runMain(main)
