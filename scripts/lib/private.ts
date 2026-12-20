/**
 * @file Recognises private details in text, and reads the lines a diff adds.
 *
 * A finding never includes the text that matched, so that a report can't leak what it found.
 */

/** What kind of private detail was found, and on which line. */
export interface Finding { kind: string; line: number }
/** A line added to a file, with its number in the new version. */
export interface AddedLine { file: string; line: number; text: string }

/** What to look for. A match that `allow` accepts is ignored, such as an example address. */
const PATTERNS: readonly { kind: string; pattern: RegExp; allow?: (match: string) => boolean }[] = [
  { kind: 'private key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { kind: 'access token', pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{40,}|AKIA[0-9A-Z]{16}|sk-ant-[\w-]{20,})/g },
  { kind: 'real hostname', pattern: /\b[a-z0-9-]+\.duckdns\.org\b/gi, allow: host => /^(?:your-name|example|www)\./i.test(host) },
  { kind: 'real hostname', pattern: /\b[a-z0-9-]+\.ts\.net\b/gi, allow: host => /^(?:your-machine|example)\./i.test(host) },
  {
    kind: 'email address',
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    allow: email => /^(?:git@github\.com|noreply@anthropic\.com)$/i.test(email)
      || /@(?:users\.noreply\.github\.com|example\.(?:com|org|net)|(?:your-name|example)\.duckdns\.org|(?:your-machine|example)\.ts\.net)$/i.test(email),
  },
  // Not part of a longer number, and not a browser version such as Chrome/158.0.0.0.
  { kind: 'public IP address', pattern: /(?<![\w.\/-])\d{1,3}(?:\.\d{1,3}){3}(?![\w.]*\d)/g, allow: address => !isPublicAddress(address) },
  { kind: 'public IP address', pattern: /(?<=:\/\/)\d{1,3}(?:\.\d{1,3}){3}(?![\w.]*\d)/g, allow: address => !isPublicAddress(address) },
  // Literal IPv6 addresses (requires `::` or 4+ colon groups so HH:MM:SS timestamps and CSS `::before` don't match).
  {
    kind: 'public IPv6 address',
    pattern: /(?<![\w:])(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,6}:(?:[0-9a-f]{1,4}:?){1,6}|(?:[0-9a-f]{1,4}:){4,}[0-9a-f]{1,4})(?![\w:])/gi,
    allow: address => !isPublicIpv6(address),
  },
]

/** Whether an IPv4 address could belong to a real server on the internet. */
function isPublicAddress(address: string): boolean {
  const [a, b, c, d] = address.split('.').map(Number) as [number, number, number, number]
  if ([a, b, c, d].some(n => n > 255)) return false
  const reserved = a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168)
    // Set aside for examples.
    || (a === 192 && b === 0 && c === 2) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)
  return !reserved
}

/** Whether an IPv6 address could belong to a real server on the internet. */
function isPublicIpv6(address: string): boolean {
  const lower = address.toLowerCase()
  const colons = (lower.match(/:/g) ?? []).length
  if (colons < 2 || colons > 7) return false
  if (lower.includes('::') && lower.split('::').length > 2) return false
  if (lower === '::' || lower === '::1') return false
  // Documentation, link-local, unique-local, multicast, or IPv4-mapped loopback/private placeholders.
  return !/^(?:2001:0?db8:|fe[89ab][0-9a-f]:|f[cd][0-9a-f]{2}:|ff[0-9a-f]{2}:)/i.test(lower)
}

/** Finds private details. The result says what and where, but never repeats the text itself. */
export function findPrivate(text: string, terms: readonly string[] = []): Finding[] {
  return text.split('\n').flatMap((content, i) => {
    const kinds = PATTERNS.filter(({ pattern, allow }) => [...content.matchAll(pattern)].some(([match]) => !allow?.(match))).map(p => p.kind)
    if (terms.some(term => content.toLowerCase().includes(term.toLowerCase()))) kinds.push('listed private term')
    return [...new Set(kinds)].map(kind => ({ kind, line: i + 1 }))
  })
}

/** The lines a diff adds. Expects output from `git diff --unified=0`. */
export function addedLines(diff: string): AddedLine[] {
  const added: AddedLine[] = []
  let file = ''
  let line = 0
  /** Lines left in the current block, which tells content apart from headers. */
  let left = 0
  for (const row of diff.split('\n')) {
    if (left > 0) {
      if (row.startsWith('+')) {
        added.push({ file, line: line++, text: row.slice(1) })
        left--
      }
      continue
    }
    const block = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(row)
    if (block) {
      line = Number(block[1])
      left = Number(block[2] ?? 1)
    } else if (row.startsWith('+++ ')) file = row.slice(4).replace(/^"?b\//, '').replace(/"?\t?$/, '')
  }
  return added
}
