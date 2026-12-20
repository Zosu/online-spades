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
import { DEPLOY_TARGETS, release } from './lib/release.ts'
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
    /** Asks the VM what it is running, whether its services are up, who is connected, and live deploy-file hashes. */
    status() {
      const hashChecks = DEPLOY_TARGETS.map(({ repo, live }) =>
        `if [ -f ${live} ]; then printf '%s:%s;' '${repo}' "$(sudo sha256sum ${live} | awk '{print $1}')"; fi`).join('\n')
      const facts = ask(`
echo "commit=$(sudo git -C /opt/spades rev-parse HEAD)"
echo "spades=$(systemctl is-active spades || true)"
echo "caddy=$(systemctl is-active caddy || true)"
${COUNT}
echo "connections=$connections"
echo "host=$(sudo sed -n 's/^SITE_HOST=//p' /etc/caddy/spades.env)"
echo "deployhash=$(${hashChecks})"`)
      const deployHashes = Object.fromEntries(
        (facts.deployhash ?? '').split(';').filter(Boolean).map(pair => {
          const idx = pair.indexOf(':')
          return [pair.slice(0, idx), pair.slice(idx + 1)]
        }),
      )
      return {
        commit: facts.commit ?? '', host: facts.host ?? '', connections: Number(facts.connections),
        stopped: ['spades', 'caddy'].filter(name => facts[name] !== 'active'),
        deployHashes,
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
latest=$(sudo ls -t /var/lib/spades/backups/*.db 2>/dev/null | head -1 || true)
echo "backup=$(if [ -n "$latest" ]; then basename "$latest"; fi)"
echo "backupepoch=$(if [ -n "$latest" ]; then sudo stat -c %Y "$latest"; fi)"
echo "buildid=$(sudo cat /opt/spades/dist/build-id.txt 2>/dev/null || true)"
echo "backuptimer=$(systemctl is-active spades-backup.timer || true)"
echo "nodetimer=$(systemctl is-active spades-node-check.timer || true)"
echo "building=$(pgrep -cu spades-build || true)"
echo "integrity=$(sudo node -e 'const { DatabaseSync } = require("node:sqlite"); console.log(new DatabaseSync("/var/lib/spades/spades.db", { readOnly: true }).prepare("PRAGMA integrity_check").get().integrity_check)' 2>/dev/null)"`)
      const timersStopped = [
        facts.backuptimer === 'active' ? null : 'spades-backup.timer',
        facts.nodetimer === 'active' ? null : 'spades-node-check.timer',
      ].filter((name): name is string => name !== null)
      const epoch = facts.backupepoch ? Number(facts.backupepoch) : undefined
      return {
        restarts: facts.restarts ?? '?',
        backup: facts.backup ?? '',
        backupEpoch: epoch !== undefined && Number.isFinite(epoch) ? epoch : undefined,
        buildId: facts.buildid || undefined,
        timersStopped,
        integrity: facts.integrity ?? 'no answer',
        buildProcesses: Number(facts.building),
      }
    },
    publicProblems,
  }
}

/**
 * Looks at the site as a visitor would.
 *
 * @returns What is wrong, never naming the host.
 */
async function publicProblems(host: string, expectedBuildId?: string): Promise<string[]> {
  if (!/^[a-z0-9.-]+$/i.test(host)) return ['the VM did not say what its hostname is']
  const problems: string[] = []
  /** Fetches an address, giving up after 20 seconds. */
  const load = (url: string, init: RequestInit = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(20_000) })
  /** Leaves the hostname out, because errors get copied into notes. */
  const attempt = async (what: string, test: () => Promise<boolean>) => {
    if (!await test().catch(() => false)) problems.push(what)
  }
  const checks = [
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
  ]
  if (expectedBuildId) {
    checks.push(attempt('the public build-id does not match the installed build', async () => {
      const res = await load(`https://${host}/build-id.txt`)
      return res.ok && (await res.text()).trim() === expectedBuildId
    }))
  }
  await Promise.all(checks)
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
