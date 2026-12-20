/**
 * @file What every script shares: options, errors, exit codes, and running Git and other programs.
 *
 * A script should end with `if (import.meta.main) await runMain(main)`. Importing it then runs nothing,
 * which lets tests use its functions.
 */

import { spawn, spawnSync } from 'node:child_process'
import { createWriteStream, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { ParseArgsConfig } from 'node:util'
import { parseArgs } from 'node:util'

/** The project's folder, wherever a script is started from. */
export const ROOT = resolve(import.meta.dirname, '../..')
/** Logs, and the result of the last verification. Not in Git. */
export const VERIFY_DIR = join(ROOT, '.verify')

/** Something that can be expected to go wrong, so the message alone is enough. Anything else is shown with where it happened. */
export class Problem extends Error {}
/** The command was used wrongly. Ends with exit code 2 instead of 1. */
export class UsageError extends Problem {}

/** Reads the command line. `--help` prints the help and ends the program. */
export function readOptions<T extends NonNullable<ParseArgsConfig['options']>>(help: string, options: T, allowPositionals = false) {
  let parsed
  try {
    parsed = parseArgs({ options: { ...options, help: { type: 'boolean', short: 'h' } }, allowPositionals, strict: true })
  } catch (error) {
    throw new UsageError((error as Error).message)
  }
  if ((parsed.values as { help?: boolean }).help) {
    console.log(help.trim())
    process.exit(0)
  }
  return parsed as unknown as ReturnType<typeof parseArgs<{ options: T; allowPositionals: true }>>
}

/** Runs a script's main function, turning errors into a short message and an exit code. */
export async function runMain(main: () => Promise<number> | number): Promise<void> {
  try {
    process.exitCode = await main()
  } catch (error) {
    const usage = error instanceof UsageError
    console.error(usage ? `${error.message}\nUse --help to see how this works.` : error instanceof Problem ? error.message : error)
    process.exitCode = usage ? 2 : 1
  }
}

/**
 * Reads a whole number above 0 from an option.
 *
 * @param name The option's name, for the message.
 * @throws {UsageError} If it is anything else.
 */
export function positiveInteger(name: string, text: string): number {
  if (!/^[1-9]\d*$/.test(text)) throw new UsageError(`--${name} must be a whole number above 0, not "${text}".`)
  return Number(text)
}

/** Runs git and returns what it printed. Throws if it fails. */
export function git(cwd: string, ...args: string[]): string {
  const { status, stdout, stderr, error } = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  if (error) throw error
  if (status !== 0) {
    const command = args.find(a => !a.startsWith('-') && !a.includes('='))
    throw new Problem(`git ${command} failed: ${stderr.trim()}`)
  }
  return stdout.trimEnd()
}

/** The file a package's command runs, so that it can be started the same way on every system. */
export function packageCommand(name: string, command: string): string {
  const folder = join(ROOT, 'node_modules', name)
  const { bin } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { bin: string | Record<string, string> }
  return join(folder, typeof bin === 'string' ? bin : bin[command]!)
}

/** Runs a Node program to its end, keeping its output in a file. */
export function runNode(args: string[], logFile: string, env: NodeJS.ProcessEnv = {}): Promise<{ code: number; output: string }> {
  return new Promise((done, fail) => {
    const file = createWriteStream(logFile)
    const child = spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8')
      stream.on('data', (text: string) => { output += text; file.write(text) })
    }
    child.once('error', fail)
    child.once('close', code => file.end(() => done({ code: code ?? 1, output })))
  })
}
