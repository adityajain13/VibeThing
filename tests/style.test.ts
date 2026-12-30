import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { describe, expect, it } from 'vitest'

// the renderer's styles live in index.css as tokens (see DESIGN.md)
const root = fileURLToPath(new URL('../src/renderer/src', import.meta.url))
const TOKENS = 'index.css'

// colours that are not Atlas tokens, each file with the reason it keeps them
const ALLOWED: Record<string, string[]> = {
  // pure black of the CarThing device mock-up and its theme preview
  'pages/Customize/Customize.module.css': ['#000'],
  // user-pickable colours, saved to the config and sent to the CarThing
  'pages/Customize/tabs/AppearanceTab.tsx': [
    '#1ed760',
    '#6ea8ff',
    '#ff7a59',
    '#f5c211',
    '#c061cb',
    '#ff5c8a',
    '#eef0f2'
  ],
  'pages/Customize/tabs/MacrosTab.tsx': [
    '#5865f2',
    '#1ed760',
    '#ff5c5c',
    '#ffa63d',
    '#f5c211',
    '#2ec2c2',
    '#c061cb',
    '#555555'
  ],
  'pages/Customize/tabs/WidgetsTab.tsx': ['#4f8cff', '#ff7a59', '#2ec27e', '#c061cb', '#f5c211']
}

const EM_DASH = '\u2014'
const HEX = /#[0-9a-fA-F]{3,8}\b/g

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return walk(full)
    return /\.(css|tsx)$/.test(entry.name) ? [full] : []
  })
}

const files = walk(root).map(file => ({
  key: path.relative(root, file).split(path.sep).join('/'),
  text: fs.readFileSync(file, 'utf8')
}))

describe('Atlas style', () => {
  it('finds the renderer sources', () => {
    expect(files.length).toBeGreaterThan(20)
  })

  it('uses no hex colour outside index.css and the allowlist', () => {
    const offenders: string[] = []
    for (const { key, text } of files) {
      if (key === TOKENS) continue
      const allowed = (ALLOWED[key] ?? []).map(c => c.toLowerCase())
      const found = (text.match(HEX) ?? []).map(c => c.toLowerCase())
      for (const colour of found) {
        if (!allowed.includes(colour)) offenders.push(`${key}: ${colour}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('has no --brand variables', () => {
    const offenders = files.filter(({ text }) => text.includes('--brand')).map(({ key }) => key)
    expect(offenders).toEqual([])
  })

  it('has no em dashes in interface text or code', () => {
    const offenders = files.filter(({ text }) => text.includes(EM_DASH)).map(({ key }) => key)
    expect(offenders).toEqual([])
  })
})
