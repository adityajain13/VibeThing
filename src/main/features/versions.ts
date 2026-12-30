// Parses 'v1.2.3' or '1.2.3' into numeric parts, or null when it isn't a plain
// dotted-number version
function parseVersion(version: string): number[] | null {
  const parts = version.replace(/^v/, '').split('.')
  const numbers: number[] = []
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null
    numbers.push(Number(part))
  }
  return numbers
}

/**
 * True when `candidate` is a newer release than `current`. Pre-release
 * candidates (anything with a '-') and unparsable versions are never newer.
 */
export function isNewer(candidate: string, current: string): boolean {
  if (candidate.includes('-')) return false

  const next = parseVersion(candidate)
  const now = parseVersion(current)
  if (!next || !now) return false

  const length = Math.max(next.length, now.length)
  for (let i = 0; i < length; i++) {
    const a = next[i] ?? 0
    const b = now[i] ?? 0
    if (a !== b) return a > b
  }
  return false
}
