/**
 * @file Command: puts a finished branch on the live site.
 *
 * This file holds everything that touches the outside world: commands on the VM over SSH, and requests
 * to the public site. The steps and their order are in `lib/release.ts`, which can be tested without
 * either. Run it with --help for usage, or see docs/scripts.md.
 */

import { connect } from 'node:net'
import { Problem, readOptions, ROOT, runMain, UsageError, VERIFY_DIR } from './lib/cli.ts'
import type { Live } from './lib/release.ts'
import { release } from './lib/release.ts'
import { loadVerification } from './lib/verification.ts'
import { DEFAULT_HOST, readFacts, requireHost, runOnVm } from './lib/vm.ts'

const HELP = `
Puts a finished branch on the live site.

  node scripts/release.ts my-branch          checks whether it can be released, and changes nothing
  node scripts/release.ts my-branch --yes    merges, pushes, updates the site, checks it and records it

It refuses unless:
- everything is committed, and main matches GitHub
- the branch goes straight onto main
- npm run verify passed in full for this code (later changes to documents are fine)
- the new commits contain no private details
- the site is healthy and nobody is connected

If it stops partway, run it again: it carries on from where it was. If the new version does not start,
the VM goes back to the old one by itself.

It needs SSH access to the VM. Pass --host NAME or set the SPADES_SSH_HOST variable to your alias in ~/.ssh/config.
Exit code: 0 if ready or released, 1 if not, 2 if the command was used wrongly.
`

/** Shell command, run on the VM, that counts open connections to the game. */
const COUNT = `connections=$(sudo ss -Htn state established '( sport = :3000 )' | wc -l)`
/** Exit code with which the VM says that somebody is connected, so it did not update. */
const IN_USE = 3

/**
 * The real live site, as the release steps need it.
 *
 * @param host The VM's name in ~/.ssh/config.
 */
function liveSite(host: string): Live {
  /** Runs a script on the VM and reads the facts it prints. */
  const ask = (script: string) => {
    const { code, output, errors } = runOnVm(host, `set -eu\n${script}`)
    if (code !== 0) throw new Problem(`The VM did not answer properly: ${errors.trim() || `exit code ${code}`}`)
    return readFacts(output)
  }
  return {
    /** Asks the VM what it is running, whether its services are up, and who is connected. */
    status() {
      const facts = ask(`
echo "commit=$(sudo git -C /opt/spades rev-parse HEAD)"
echo "spades=$(systemctl is-active spades || true)"
echo "caddy=$(systemctl is-active caddy || true)"
${COUNT}
echo "connections=$connections"
echo "host=$(sudo sed -n 's/^SITE_HOST=//p' /etc/caddy/spades.env)"`)
      return {
        commit: facts.commit ?? '', host: facts.host ?? '', connections: Number(facts.connections),
        stopped: ['spades', 'caddy'].filter(name => facts[name] !== 'active'),
      }
    },
    /** Counts connections and updates in one SSH call, so that nobody can join in between. */
    update() {
      const { code, output, errors } = runOnVm(host, `set -eu
${COUNT}
if [ "$connections" != 0 ]; then exit ${IN_USE}; fi
sudo /opt/spades/deploy/update.sh </dev/null`, 10 * 60_000)
      if (code === IN_USE) return 'in use'
      if (code !== 0) throw new Problem(`The update failed. The VM goes back to the old version if the new one does not start.\n${output.trim()}\n${errors.trim()}`)
      return 'updated'
    },
    /** Looks for signs of trouble after an update. The database is opened for reading only. */
    details() {
      const facts = ask(`
echo "restarts=$(systemctl show spades -p NRestarts --value)"
echo "backup=$(sudo ls -t /var/lib/spades/backups | head -1)"
echo "building=$(pgrep -cu spades-build || true)"
echo "integrity=$(sudo node -e 'const { DatabaseSync } = require("node:sqlite"); console.log(new DatabaseSync("/var/lib/spades/spades.db", { readOnly: true }).prepare("PRAGMA integrity_check").get().integrity_check)' 2>/dev/null)"`)
      return { restarts: facts.restarts ?? '?', backup: facts.backup ?? '', integrity: facts.integrity ?? 'no answer', buildProcesses: Number(facts.building) }
    },
    publicProblems,
  }
}

/**
 * Looks at the site as a visitor would.
 *
 * @returns What is wrong, never naming the host.
 */
async function publicProblems(host: string): Promise<string[]> {
  if (!/^[a-z0-9.-]+$/i.test(host)) return ['the VM did not say what its hostname is']
  const problems: string[] = []
  /** Fetches an address, giving up after 20 seconds. */
  const load = (url: string, init: RequestInit = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(20_000) })
  /** Leaves the hostname out, because errors get copied into notes. */
  const attempt = async (what: string, test: () => Promise<boolean>) => {
    if (!await test().catch(() => false)) problems.push(what)
  }
  await Promise.all([
    // fetch also refuses a certificate that is not valid.
    attempt('the page or its files do not load over HTTPS', async () => {
      const page = await load(`https://${host}/`)
      const files = [...(await page.text()).matchAll(/\/assets\/[\w.-]+/g)].map(([path]) => path)
      const loaded = await Promise.all(files.map(async path => (await load(`https://${host}${path}`)).ok))
      return page.ok && files.length >= 2 && loaded.every(Boolean)
    }),
    attempt('HTTP does not lead to HTTPS', async () =>
      (await load(`http://${host}/`, { redirect: 'manual' })).headers.get('location')?.startsWith('https://') ?? false),
    attempt('port 3000 can be reached from outside', async () => !await canConnect(host, 3000)),
  ])
  return problems
}

/** Whether a port accepts connections from this computer. Gives up after 5 seconds. */
const canConnect = (host: string, port: number) => new Promise<boolean>(done => {
  const socket = connect({ host, port, timeout: 5000 })
  /** Closes the socket and gives the answer. */
  const finish = (open: boolean) => { socket.destroy(); done(open) }
  socket.once('connect', () => finish(true)).once('timeout', () => finish(false)).once('error', () => finish(false))
})

/** Reads the options and runs the release. Without --yes it only checks. */
async function main(): Promise<number> {
  const { values, positionals } = readOptions(HELP, { yes: { type: 'boolean' }, host: { type: 'string', default: DEFAULT_HOST } }, true)
  const [branch, ...rest] = positionals
  if (!branch || rest.length > 0) throw new UsageError('Give the name of one branch.')
  if (branch === 'main') throw new UsageError('Give the branch to release, not main.')
  const ok = await release({
    cwd: ROOT, branch, yes: Boolean(values.yes), live: liveSite(requireHost(values.host as string)), verification: loadVerification(VERIFY_DIR), say: console.log,
  })
  return ok ? 0 : 1
}

if (import.meta.main) await runMain(main)
