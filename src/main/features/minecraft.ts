import fs from 'fs'
import path from 'path'

/** From the sharpest down; older versions only have the small ones */
const ICONS = ['icons/icon_256x256.png', 'icons/icon_128x128.png', 'icons/icon_48x48.png']

/** Where launchers keep Minecraft's files, below %APPDATA% or the home folder */
const APPDATA_FOLDERS = [
  ['ModrinthApp', 'meta', 'assets'],
  ['com.modrinth.theseus', 'meta', 'assets'],
  ['.minecraft', 'assets'],
  ['PrismLauncher', 'assets']
]
const HOME_FOLDERS = [['curseforge', 'minecraft', 'Install', 'assets']]

/** Launchers often bring their own Java, so the asset folder can be next to one of its parents */
function assetFolders(javaPath: string): string[] {
  const found: string[] = []
  let dir = path.dirname(javaPath)
  for (let i = 0; i < 7; i++) {
    found.push(path.join(dir, 'assets'))
    const up = path.dirname(dir)
    if (up === dir) break
    dir = up
  }
  const { APPDATA, USERPROFILE } = process.env
  if (APPDATA) found.push(...APPDATA_FOLDERS.map(f => path.join(APPDATA, ...f)))
  if (USERPROFILE) found.push(...HOME_FOLDERS.map(f => path.join(USERPROFILE, ...f)))
  return found
}

/**
 * Minecraft's own icon from the game files on this PC. They are stored by hash; the index files
 * say which hash belongs to which name.
 */
export async function minecraftIcon(javaPath: string): Promise<Buffer | null> {
  for (const assets of assetFolders(javaPath)) {
    const dir = path.join(assets, 'indexes')
    const names = (await fs.promises.readdir(dir).catch(() => [])).filter(n => n.endsWith('.json'))
    // newest version first: "27.json" before "5.json"
    names.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))

    for (const name of names) {
      try {
        const { objects } = JSON.parse(await fs.promises.readFile(path.join(dir, name), 'utf8'))
        for (const icon of ICONS) {
          const hash = objects?.[icon]?.hash
          if (typeof hash !== 'string' || !/^[0-9a-f]{40}$/.test(hash)) continue
          const file = path.join(assets, 'objects', hash.slice(0, 2), hash)
          const data = await fs.promises.readFile(file).catch(() => null)
          if (data) return data
        }
      } catch {
        // a half-downloaded index; the next one may do
      }
    }
  }
  return null
}
