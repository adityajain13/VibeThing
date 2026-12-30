import { readFileSync } from 'fs'
import { resolve } from 'path'
import legacy from '@vitejs/plugin-legacy'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))

export default defineConfig({
  // the device opens the page from this folder as a file:// address
  base: '/usr/share/qt-superbird-app/webapp/',
  // the CarThing's browser is Chrome 69 and cannot load modules from a file
  plugins: [react(), legacy({ targets: ['Chrome 69'], renderModernChunks: false })],
  resolve: { alias: { '@': resolve('src') } },
  define: { __VERSION__: JSON.stringify(version) }
})
