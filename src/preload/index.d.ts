import type { Api, EventName } from '../shared/ipc.js'

declare global {
  interface Window {
    api: Api & {
      on: (event: EventName, listener: (...args: unknown[]) => void) => () => void
    }
  }
}
