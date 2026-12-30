import { net, protocol } from 'electron'
import fs from 'fs'
import path from 'path'
import { pathToFileURL } from 'url'
import { previewDir } from './device/clientFiles.js'
import { imagePath } from './features/shortcuts.js'

// Registered before the app is ready.
export function registerSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'shortcut', privileges: { standard: true, supportFetchAPI: true, secure: true } },
    { scheme: 'vibepreview', privileges: { standard: true, supportFetchAPI: true, secure: true } }
  ])
}

// Serves files from the preview client folder. Paths outside it are refused.
function servePreview(url: URL) {
  const root = previewDir()
  if (!root) return new Response('Not found', { status: 404 })
  const requested = decodeURIComponent(url.pathname).replace(/^\/usr\/share\/qt-superbird-app\/webapp\//, '')
  const target = path.resolve(root, requested.replace(/^\/+/, '') || 'index.html')
  const relative = path.relative(root, target)
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    return new Response('Forbidden', { status: 403 })
  }
  return net.fetch(pathToFileURL(target).toString())
}

export function registerProtocols(): void {
  protocol.handle('shortcut', request => {
    const file = imagePath(new URL(request.url).hostname)
    if (!file || !fs.existsSync(file)) return new Response('Not found', { status: 404 })
    return net.fetch(pathToFileURL(file).toString())
  })
  protocol.handle('vibepreview', request => servePreview(new URL(request.url)))
}
