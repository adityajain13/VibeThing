// One definition of every call the windows can make to the main process.
// Main registers handlers against `Api`, the preload builds `window.api` from `calls`.

export interface Shortcut {
  id: string
  command: string
}

export interface UpdateState {
  status: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'error'
  version?: string
  percent?: number
  error?: string
  url?: string
  canInstall: boolean
  needsPermission: boolean
}

export interface PatchInfo {
  name: string
  description: string
  installed: boolean
}

export interface ScreensaverUploadResult {
  success: boolean
  error?: string
  message?: string
}

export interface SpotifyState {
  clientId: string | null
  signedIn: boolean
  redirectUri: string
}

export interface VlcSettings {
  enabled: boolean
  port: number
  hasPassword: boolean
}

export interface VlcSettingsInput {
  enabled: boolean
  port: number
  password?: string
}

export interface ExportResult {
  ok: true
  path: string
  count: number
}

export interface ImportResult {
  ok: true
  count: number
}

export interface Failure {
  ok: false
  canceled?: boolean
  error?: string
}

export interface Api {
  findCarThing(): Promise<string | boolean>
  findSetupCarThing(): Promise<'not_found' | 'not_installed' | 'ready'>
  rebootCarThing(): Promise<void>
  restoreCarThing(): Promise<void>
  installApp(): Promise<string | true>
  startServer(): Promise<void>
  stopServer(): Promise<void>
  getServerInfo(): Promise<{ running: boolean; port: number | null }>
  forwardSocketServer(): Promise<void>
  getVersion(): Promise<string>
  getStorageValue(key: string): Promise<unknown>
  setStorageValue(key: string, value: unknown): Promise<void>
  triggerCarThingStateUpdate(): Promise<void>
  uploadShortcutImage(name: string): Promise<string>
  removeNewShortcutImage(): Promise<void>
  getShortcuts(): Promise<Shortcut[]>
  addShortcut(shortcut: Shortcut): Promise<void>
  removeShortcut(id: string): Promise<void>
  updateShortcut(shortcut: Shortcut): Promise<void>
  isDevMode(): Promise<boolean>
  getBrightness(): Promise<number>
  setBrightness(brightness: number): Promise<void>
  getPatches(): Promise<PatchInfo[] | false>
  applyPatch(patchName: string): Promise<void>
  restartPlaybackHandler(): Promise<void>
  hasCustomClient(): Promise<boolean>
  importCustomClient(): Promise<boolean | string>
  removeCustomClient(): Promise<void>
  getLogs(): Promise<string[]>
  clearLogs(): Promise<void>
  downloadLogs(): Promise<void>
  uploadScreensaverImage(): Promise<ScreensaverUploadResult>
  removeScreensaverImage(): Promise<boolean>
  hasCustomScreensaverImage(): Promise<boolean>
  openDevTools(): Promise<void>
  getUpdateState(): Promise<UpdateState>
  checkUpdate(): Promise<UpdateState>
  installUpdate(): Promise<void>
  openUpdatePage(): Promise<void>
  findOpenPort(): Promise<number>
  isPortOpen(port: number): Promise<boolean>
  geocodeLocation(query: string): Promise<{ name: string; latitude: number; longitude: number }[]>
  testMacro(macro: unknown): Promise<boolean>
  getMixerTargets(): Promise<{ id: string; name: string }[] | null>
  validateKeys(keys: string): Promise<boolean>
  getClientConfig(): Promise<unknown>
  getMacros(): Promise<unknown[]>
  hasPreviewClient(): Promise<boolean>
  exportSettings(): Promise<ExportResult | Failure>
  importSettings(): Promise<ImportResult | Failure>
  getPreviewConnection(): Promise<{
    port: number
    password: string
  } | null>
  getVlcSettings(): Promise<VlcSettings>
  saveVlcSettings(settings: VlcSettingsInput): Promise<boolean>
  testVlc(settings: { port: number; password?: string }): Promise<'ok' | 'auth' | 'offline'>
  testNotifications(): Promise<{
    ok: boolean
    error?: string
    recent?: {
      app: string
      source: string
      at: string
      matches: boolean
      title: string
      details: string
    }[]
  }>
  sendTestNotification(): Promise<boolean>
  quitApp(): Promise<void>
  spotifySignIn(clientId: string): Promise<{ ok: true } | { ok: false; error: string }>
  spotifyState(): Promise<SpotifyState>
  spotifySignOut(): Promise<void>
}

// Every method name, in one list the preload loops over.
export const calls = [
  'findCarThing',
  'findSetupCarThing',
  'rebootCarThing',
  'restoreCarThing',
  'installApp',
  'startServer',
  'stopServer',
  'getServerInfo',
  'forwardSocketServer',
  'getVersion',
  'getStorageValue',
  'setStorageValue',
  'triggerCarThingStateUpdate',
  'uploadShortcutImage',
  'removeNewShortcutImage',
  'getShortcuts',
  'addShortcut',
  'removeShortcut',
  'updateShortcut',
  'isDevMode',
  'getBrightness',
  'setBrightness',
  'getPatches',
  'applyPatch',
  'restartPlaybackHandler',
  'hasCustomClient',
  'importCustomClient',
  'removeCustomClient',
  'getLogs',
  'clearLogs',
  'downloadLogs',
  'uploadScreensaverImage',
  'removeScreensaverImage',
  'hasCustomScreensaverImage',
  'openDevTools',
  'getUpdateState',
  'checkUpdate',
  'installUpdate',
  'openUpdatePage',
  'findOpenPort',
  'isPortOpen',
  'geocodeLocation',
  'testMacro',
  'getMixerTargets',
  'validateKeys',
  'getClientConfig',
  'getMacros',
  'hasPreviewClient',
  'exportSettings',
  'importSettings',
  'getPreviewConnection',
  'getVlcSettings',
  'saveVlcSettings',
  'testVlc',
  'testNotifications',
  'sendTestNotification',
  'quitApp',
  'spotifySignIn',
  'spotifyState',
  'spotifySignOut'
] as const

// Compile-time check: `calls` and `Api` name exactly the same methods.
type Missing = Exclude<keyof Api, (typeof calls)[number]>
type Extra = Exclude<(typeof calls)[number], keyof Api>
export const callsMatchApi: [Missing, Extra] extends [never, never] ? true : never = true

// Events the main process pushes to windows.
export const events = ['serverStatus', 'carThingState', 'updateState'] as const
export type EventName = (typeof events)[number]
