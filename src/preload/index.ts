import { contextBridge, ipcRenderer } from 'electron'
import { calls, events, type Api, type EventName } from '../shared/ipc.js'

type Listener = (...args: unknown[]) => void

// Each method name is also the IPC channel name.
const invokers = Object.fromEntries(
  calls.map(name => [name, (...args: unknown[]) => ipcRenderer.invoke(name, ...args)])
) as unknown as Api

const api = {
  ...invokers,
  on: (event: EventName, listener: Listener): (() => void) => {
    if (!(events as readonly string[]).includes(event)) {
      throw new Error(`Unknown event: ${event}`)
    }
    const wrapped = (_event: unknown, ...args: unknown[]): void => listener(...args)
    ipcRenderer.on(event, wrapped)
    return () => {
      ipcRenderer.removeListener(event, wrapped)
    }
  }
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-expect-error: only reached without context isolation, typed in index.d.ts
  window.api = api
}
