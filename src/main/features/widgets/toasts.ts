import crypto from 'crypto'

/**
 * Pure helpers for Windows toast notifications: reading the stored XML,
 * matching the user's filter, and remembering which toasts were already seen.
 * No Electron or Node database imports, so these are easy to test.
 */

const XML_ENTITY = /&(#x[0-9a-f]+|#\d+|lt|gt|quot|apos|amp);/gi
const NAMED: Record<string, string> = {
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  amp: '&'
}

/** Decodes XML entities in one pass, so `&#38;lt;` becomes `&lt;` and not `<` */
export function decodeXml(text: string): string {
  return text.replace(XML_ENTITY, (whole, body: string) => {
    const lower = body.toLowerCase()
    if (lower[0] === '#') {
      const code = lower[1] === 'x' ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10)
      // leave out-of-range references alone rather than throwing
      if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return whole
      return String.fromCodePoint(code)
    }
    return NAMED[lower] ?? whole
  })
}

/** Text of one <text> element: CDATA is literal, everything else is markup plus entities */
function textOf(inner: string): string {
  let out = ''
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<[^>]*>|([^<]+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(inner))) {
    if (m[1] !== undefined) out += m[1]
    else if (m[2] !== undefined) out += decodeXml(m[2])
  }
  return out.trim()
}

/** Pull the title, body and source out of a toast XML payload */
export function parseToast(xml: string) {
  const content: string[] = []
  let source = ''
  const re = /<text\b([^>]*)>([\s\S]*?)<\/text>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(xml))) {
    const text = textOf(m[2])
    if (!text) continue
    if (/placement\s*=\s*["']attribution["']/.test(m[1])) {
      source = text.replace(/^via\s+/i, '')
    } else {
      content.push(text)
    }
  }
  return {
    title: content[0] ?? '',
    body: content.slice(1).join(' '),
    source
  }
}

/** Splits the user's filter ("a, b") into lowercase parts */
export function filterParts(filter: string): string[] {
  return filter
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean)
}

/**
 * True when the toast should be shown. An empty filter shows everything;
 * otherwise any comma-separated part may match the XML, the app id or the app's name.
 */
export function matchesFilter(xml: string, appId: string | null, filter: string): boolean {
  const parts = filterParts(filter)
  if (parts.length === 0) return true
  const haystack = xml.toLowerCase()
  const app = `${appId ?? ''} ${readableApp(appId)}`.toLowerCase()
  return parts.some(p => haystack.includes(p) || app.includes(p))
}

/** Payload bytes are UTF-8, or UTF-16LE when the second byte is 0 (ASCII in UTF-16) */
export function payloadToText(payload: unknown): string | null {
  if (payload === null || payload === undefined) return null
  if (typeof payload === 'string') return payload
  if (payload instanceof Uint8Array) {
    const buf = Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength)
    if (buf.length >= 2 && buf[1] === 0) return buf.toString('utf16le')
    return buf.toString('utf8')
  }
  return null
}

/**
 * Identifies one stored toast. Order alone is not unique (Windows reuses it
 * after a dismissal), so the arrival time and a hash of the payload are added.
 */
export function toastKey(row: { ord: unknown; arrival: string; payload: string }): string {
  const digest = crypto.createHash('sha1').update(row.payload, 'utf8').digest('hex')
  return `${row.ord}:${row.arrival}:${digest}`
}

const SEEN_LIMIT = 500

/**
 * Remembers toast keys so each one is reported once. The first read is a
 * baseline (everything already there counts as seen).
 */
export class SeenToasts {
  private seen = new Set<string>()

  /** Marks keys as seen without reporting them */
  baseline(keys: string[]): void {
    for (const key of keys) this.mark(key)
  }

  /** Returns the keys not seen before, in input order, and marks them seen */
  takeNew(keys: string[]): string[] {
    const fresh: string[] = []
    for (const key of keys) {
      if (this.seen.has(key)) continue
      fresh.push(key)
      this.mark(key)
    }
    return fresh
  }

  private mark(key: string) {
    // re-adding moves the key to the end, so the oldest entries are pruned first
    this.seen.delete(key)
    this.seen.add(key)
    while (this.seen.size > SEEN_LIMIT) {
      const oldest = this.seen.values().next().value as string
      this.seen.delete(oldest)
    }
  }
}

const KNOWN_APPS: Record<string, string> = {
  '308046B0AF4A39CB': 'Firefox'
}

/** A readable app name from a toast's app id (AUMID) */
export function readableApp(appId: string | null): string {
  const id = appId ?? ''
  const known = KNOWN_APPS[id.toUpperCase()]
  if (known) return known
  const lower = id.toLowerCase()
  if (lower.includes('firefox')) return 'Firefox'
  if (lower.includes('chrome')) return 'Chrome'
  return id.split(/[\\!]/).pop() || 'Unknown app'
}

/** ISO time from a FILETIME (100ns ticks since 1601), given as text because it is too big for a JS number */
export function fileTimeToIso(filetime: string): string {
  try {
    const ms = BigInt(filetime) / 10000n - 11644473600000n
    return new Date(Number(ms)).toISOString()
  } catch {
    return ''
  }
}

/**
 * What a toast is made of, for finding out why one is not recognised. Only known-safe parts are
 * listed (tag names, layout, website addresses, the names of its fields), so no names, messages,
 * links or folders can end up in it.
 */
export function describeToast(xml: string): string {
  const plain = decodeXml(xml)
  const unique = (list: string[]) => [...new Set(list)].join(', ') || 'none'
  const all = (text: string, re: RegExp) => [...text.matchAll(re)].map(m => m[1])
  const { source } = parseToast(xml)
  return [
    `layout: ${unique(all(xml, /<binding\b[^>]*\btemplate="(\w+)"/g))}`,
    `tags: ${unique(all(xml, /<([a-z]+)\b/gi))}`,
    `texts: ${
      all(xml, /<text\b[^>]*?(?:\/>|>([\s\S]*?)<\/text>)/g)
        .map(t => textOf(t ?? '').length)
        .join(', ') || 'none'
    } characters`,
    `attribution: ${!source ? 'none' : /^[\w-]+(\.[\w-]+)+(:\d+)?$/.test(source) ? source : 'other text'}`,
    `websites: ${unique(all(plain, /\b(https?:\/\/[\w.-]+(?::\d+)?)/gi))}`,
    `fields: ${unique(all(plain, /"([a-z]{2,30})"\s*:/gi))}`
  ].join('\n')
}
