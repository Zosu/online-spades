/**
 * @file Running commands on the virtual machine that hosts the live site.
 */

import { spawnSync } from 'node:child_process'
import { UsageError } from './cli.ts'

/** The SSH host alias from `SPADES_SSH_HOST`, if set. Its address stays in ~/.ssh/config, out of the repository. */
export const DEFAULT_HOST = process.env.SPADES_SSH_HOST ?? ''

/** Returns the chosen SSH host alias, or throws a usage error if none was configured. */
export function requireHost(host: string | undefined): string {
  const name = host?.trim() ?? ''
  if (!name) throw new UsageError('Specify the SSH host with --host or the SPADES_SSH_HOST environment variable.')
  return name
}

/** Runs a bash script on the VM and returns what it printed. */
export function runOnVm(host: string, script: string, timeoutMs = 60_000): { code: number; output: string; errors: string } {
  if (host.startsWith('-')) throw new Error(`"${host}" is not an SSH host name.`)
  const { status, stdout, stderr, error } = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', host, 'bash -s'], {
    input: script, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 256 * 1024 * 1024,
  })
  if (error) throw error
  return { code: status ?? 1, output: stdout, errors: stderr }
}

/** Reads lines like `name=value`, ignoring anything else. */
export const readFacts = (output: string): Record<string, string> =>
  Object.fromEntries([...output.matchAll(/^([a-z]+)=(.*)$/gm)].map(([, name, value]) => [name!, value!.trim()]))
