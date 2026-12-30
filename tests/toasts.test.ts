import { describe, expect, it } from 'vitest'

import {
  decodeXml,
  fileTimeToIso,
  matchesFilter,
  parseToast,
  payloadToText,
  readableApp,
  SeenToasts,
  toastKey
} from '../src/main/features/widgets/toasts'

const googleMessages = `<toast launch="0"><visual><binding template="ToastGeneric">
  <text>Alex</text>
  <text>Are you free tonight?</text>
  <text placement="attribution">via messages.google.com</text>
</binding></visual></toast>`

describe('parseToast', () => {
  it('reads title, body and source from a Google Messages style toast', () => {
    expect(parseToast(googleMessages)).toEqual({
      title: 'Alex',
      body: 'Are you free tonight?',
      source: 'messages.google.com'
    })
  })

  it('joins several body lines and keeps the first text as the title', () => {
    const xml = `<toast><visual><binding>
      <text>Team chat</text><text>Sam: lunch?</text><text>Pat: yes</text>
      <text placement="attribution">via Teams</text></binding></visual></toast>`
    expect(parseToast(xml)).toEqual({ title: 'Team chat', body: 'Sam: lunch? Pat: yes', source: 'Teams' })
  })

  it('accepts single quotes around the placement attribute', () => {
    const xml = `<toast><visual><binding><text>Alex</text><text placement='attribution'>via messages.google.com</text></binding></visual></toast>`
    expect(parseToast(xml)).toEqual({ title: 'Alex', body: '', source: 'messages.google.com' })
  })

  it('decodes named and numeric entities once', () => {
    const xml = `<toast><visual><binding>
      <text>Tom &amp; Jerry</text>
      <text>&lt;b&gt;hi&lt;/b&gt; &quot;quoted&quot; &apos;single&apos;</text>
    </binding></visual></toast>`
    expect(parseToast(xml)).toEqual({
      title: 'Tom & Jerry',
      body: `<b>hi</b> "quoted" 'single'`,
      source: ''
    })
  })

  it('decodes emoji given as decimal and hex numeric entities', () => {
    const xml = `<toast><visual><binding><text>Sam</text><text>Dinner &#128512; and &#x1F355;</text></binding></visual></toast>`
    expect(parseToast(xml).body).toBe('Dinner 😀 and 🍕')
  })

  it('does not decode an escaped ampersand twice', () => {
    // &#38; is "&", so &#38;lt; is the text "&lt;", not "<"
    expect(decodeXml('&#38;lt; and &amp;lt;')).toBe('&lt; and &lt;')
  })

  it('leaves out-of-range numeric entities alone instead of throwing', () => {
    expect(decodeXml('x &#x110000; y &#99999999999;')).toBe('x &#x110000; y &#99999999999;')
  })

  it('reads CDATA text literally, including angle brackets and ampersands', () => {
    const xml = `<toast><visual><binding><text>Bob</text><text><![CDATA[3 < 5 & <b>not markup</b>]]></text></binding></visual></toast>`
    expect(parseToast(xml)).toEqual({ title: 'Bob', body: '3 < 5 & <b>not markup</b>', source: '' })
  })

  it('skips empty text elements', () => {
    const xml = `<toast><visual><binding><text>   </text><text>Alex</text><text>Hello</text></binding></visual></toast>`
    expect(parseToast(xml)).toEqual({ title: 'Alex', body: 'Hello', source: '' })
  })
})

describe('matchesFilter', () => {
  const xml = googleMessages

  it('matches everything when the filter is empty or only separators', () => {
    expect(matchesFilter(xml, null, '')).toBe(true)
    expect(matchesFilter(xml, null, '  ,  ')).toBe(true)
  })

  it('matches the default Google Messages filter', () => {
    expect(matchesFilter(xml, null, 'messages.google.com')).toBe(true)
  })

  it('matches any one of several comma-separated parts', () => {
    expect(matchesFilter(xml, null, 'whatsapp, messages.google.com')).toBe(true)
    expect(matchesFilter(xml, null, 'whatsapp,discord')).toBe(false)
  })

  it('ignores case', () => {
    expect(matchesFilter(xml, null, 'MESSAGES.Google.COM')).toBe(true)
  })

  it('matches on the app id as well as the XML', () => {
    expect(matchesFilter('<toast/>', 'Microsoft.WhatsApp_8wekyb3d8bbwe!App', 'whatsapp')).toBe(true)
  })

  it('does not match when no part is found', () => {
    expect(matchesFilter(xml, 'Firefox', 'discord')).toBe(false)
  })
})

describe('toastKey', () => {
  const row = { ord: 7, arrival: '133800000000000000', payload: googleMessages }

  it('is the same for the same toast', () => {
    expect(toastKey(row)).toBe(toastKey({ ...row }))
  })

  it('changes when the payload changes', () => {
    expect(toastKey({ ...row, payload: 'other' })).not.toBe(toastKey(row))
  })

  it('changes when a reused Order comes with a new arrival time', () => {
    expect(toastKey({ ...row, arrival: '133800000000010000' })).not.toBe(toastKey(row))
  })
})

describe('payloadToText', () => {
  it('reads UTF-8 bytes', () => {
    expect(payloadToText(Buffer.from('<toast>café</toast>', 'utf8'))).toBe('<toast>café</toast>')
  })

  it('reads UTF-16LE when the second byte is zero', () => {
    const bytes = Buffer.from('<toast>hi</toast>', 'utf16le')
    expect(payloadToText(new Uint8Array(bytes))).toBe('<toast>hi</toast>')
  })

  it('passes strings through and maps null to null', () => {
    expect(payloadToText('<toast/>')).toBe('<toast/>')
    expect(payloadToText(null)).toBeNull()
  })
})

describe('readableApp', () => {
  it('names the known Firefox app id and browsers by name', () => {
    expect(readableApp('308046B0AF4A39CB')).toBe('Firefox')
    expect(readableApp('Mozilla.Firefox.exe')).toBe('Firefox')
    expect(readableApp('Google.Chrome')).toBe('Chrome')
  })

  it('uses the last segment of other app ids', () => {
    expect(readableApp('Microsoft.WindowsStore_8wekyb3d8bbwe!App')).toBe('App')
    expect(readableApp('C:\\Apps\\Notify.exe')).toBe('Notify.exe')
  })

  it('has a fallback for no app', () => {
    expect(readableApp(null)).toBe('Unknown app')
  })
})

describe('fileTimeToIso', () => {
  it('converts a FILETIME to the same instant', () => {
    const unixMs = Date.UTC(2026, 11, 29, 12, 0, 0)
    const filetime = (BigInt(unixMs) + 11644473600000n) * 10000n
    expect(fileTimeToIso(filetime.toString())).toBe('2026-12-29T12:00:00.000Z')
  })

  it('returns an empty string for something that is not a number', () => {
    expect(fileTimeToIso('null')).toBe('')
  })
})

describe('SeenToasts', () => {
  it('does not report what the baseline already saw', () => {
    const seen = new SeenToasts()
    seen.baseline(['1:a:x', '2:b:y'])
    expect(seen.takeNew(['1:a:x', '2:b:y'])).toEqual([])
  })

  it('reports a new toast once, in input order, and never again', () => {
    const seen = new SeenToasts()
    seen.baseline(['1:a:x'])
    expect(seen.takeNew(['1:a:x', '2:b:y', '3:c:z'])).toEqual(['2:b:y', '3:c:z'])
    expect(seen.takeNew(['1:a:x', '2:b:y', '3:c:z'])).toEqual([])
  })

  it('reports a duplicate key in the same read only once', () => {
    const seen = new SeenToasts()
    seen.baseline([])
    expect(seen.takeNew(['k', 'k'])).toEqual(['k'])
  })

  it('still reports a new toast that reuses the Order of a dismissed one', () => {
    const seen = new SeenToasts()
    seen.baseline(['5:100:aaa', '6:200:bbb'])
    // the newest (Order 6) was dismissed and a new toast took Order 6
    expect(seen.takeNew(['5:100:aaa', '6:300:ccc'])).toEqual(['6:300:ccc'])
  })

  it('prunes to the 500 most recent keys', () => {
    const seen = new SeenToasts()
    const keys = Array.from({ length: 600 }, (_, i) => `k${i}`)
    expect(seen.takeNew(keys)).toHaveLength(600)
    expect(seen.takeNew(['k599', 'k100'])).toEqual([])
    expect(seen.takeNew(['k0'])).toEqual(['k0'])
  })
})
