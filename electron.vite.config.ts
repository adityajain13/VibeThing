import { resolve } from 'path'
import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'

const nodeSide = { plugins: [externalizeDepsPlugin()] }

export default defineConfig({
  main: nodeSide,
  preload: nodeSide,
  renderer: {
    plugins: [react()],
    resolve: { alias: { '@': resolve('src/renderer/src') } }
  }
})
