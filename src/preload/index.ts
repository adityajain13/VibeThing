import { contextBridge, ipcRenderer } from 'electron'

interface Shortcut {
  id: string
  command: string
}

enum IPCHandler {
  FindCarThing = 'findCarThing',
  FindSetupCarThing = 'findSetupCarThing',
  RebootCarThing = 'rebootCarThing',
  RestoreCarThing = 'restoreCarThing',
  InstallApp = 'installApp',
  StartServer = 'startServer',
  StopServer = 'stopServer',
  GetServerInfo = 'getServerInfo',
  ForwardSocketServer = 'forwardSocketServer',
  GetVersion = 'getVersion',
  GetStorageValue = 'getStorageValue',
  SetStorageValue = 'setStorageValue',
  TriggerCarThingStateUpdate = 'triggerCarThingStateUpdate',
  UploadShortcutImage = 'uploadShortcutImage',
  RemoveNewShortcutImage = 'removeNewShortcutImage',
  GetShortcuts = 'getShortcuts',
  AddShortcut = 'addShortcut',
  RemoveShortcut = 'removeShortcut',
  UpdateShortcut = 'updateShortcut',
  IsDevMode = 'isDevMode',
  GetBrightness = 'getBrightness',
  SetBrightness = 'setBrightness',
  GetPatches = 'getPatches',
  ApplyPatch = 'applyPatch',
  ValidateConfig = 'validateConfig',
  GetPlaybackHandlerConfig = 'getPlaybackHandlerConfig',
  SetPlaybackHandlerConfig = 'setPlaybackHandlerConfig',
  RestartPlaybackHandler = 'restartPlaybackHandler',
  HasCustomClient = 'hasCustomClient',
  ImportCustomClient = 'importCustomClient',
  RemoveCustomClient = 'removeCustomClient',
  GetLogs = 'getLogs',
  ClearLogs = 'clearLogs',
  DownloadLogs = 'downloadLogs',
  UploadScreensaverImage = 'uploadScreensaverImage',
  RemoveScreensaverImage = 'removeScreensaverImage',
  HasCustomScreensaverImage = 'hasCustomScreensaverImage',
  OpenDevTools = 'openDevTools',
  GetChannel = 'getChannel',
  GetUpdateState = 'getUpdateState',
  CheckUpdate = 'checkUpdate',
  InstallUpdate = 'installUpdate',
  OpenUpdatePage = 'openUpdatePage',
  FindOpenPort = 'findOpenPort',
  IsPortOpen = 'isPortOpen',
  GeocodeLocation = 'geocodeLocation',
  TestMacro = 'testMacro',
  GetMixerTargets = 'getMixerTargets',
  ValidateKeys = 'validateKeys',
  GetClientConfig = 'getClientConfig',
  GetMacros = 'getMacros',
  HasPreviewClient = 'hasPreviewClient',
  ExportSettings = 'exportSettings',
  ImportSettings = 'importSettings',
  GetPreviewConnection = 'getPreviewConnection',
  GetVlcSettings = 'getVlcSettings',
  SaveVlcSettings = 'saveVlcSettings',
  TestVlc = 'testVlc',
  TestNotifications = 'testNotifications',
  SendTestNotification = 'sendTestNotification',
  QuitApp = 'quitApp'
}

// Custom APIs for renderer
const api = {
  on: (channel: string, listener: (...args: unknown[]) => void) => {
    const _listener = (_event, ...args: unknown[]) => listener(...args)
    ipcRenderer.on(channel, _listener)

    return () => ipcRenderer.removeListener(channel, _listener)
  },
  findCarThing: () => ipcRenderer.invoke(IPCHandler.FindCarThing),
  findSetupCarThing: () =>
    ipcRenderer.invoke(IPCHandler.FindSetupCarThing),
  rebootCarThing: () => ipcRenderer.invoke(IPCHandler.RebootCarThing),
  restoreCarThing: () => ipcRenderer.invoke(IPCHandler.RestoreCarThing),
  installApp: () => ipcRenderer.invoke(IPCHandler.InstallApp),
  startServer: () => ipcRenderer.invoke(IPCHandler.StartServer),
  stopServer: () => ipcRenderer.invoke(IPCHandler.StopServer),
  getServerInfo: () => ipcRenderer.invoke(IPCHandler.GetServerInfo),
  forwardSocketServer: () =>
    ipcRenderer.invoke(IPCHandler.ForwardSocketServer),
  getVersion: () => ipcRenderer.invoke(IPCHandler.GetVersion),
  getStorageValue: (key: string) =>
    ipcRenderer.invoke(IPCHandler.GetStorageValue, key),
  setStorageValue: (key: string, value: unknown) =>
    ipcRenderer.invoke(IPCHandler.SetStorageValue, key, value),
  triggerCarThingStateUpdate: () =>
    ipcRenderer.invoke(IPCHandler.TriggerCarThingStateUpdate),
  uploadShortcutImage: (name: string) =>
    ipcRenderer.invoke(IPCHandler.UploadShortcutImage, name),
  removeNewShortcutImage: () =>
    ipcRenderer.invoke(IPCHandler.RemoveNewShortcutImage),
  getShortcuts: () => ipcRenderer.invoke(IPCHandler.GetShortcuts),
  addShortcut: (shortcut: Shortcut) =>
    ipcRenderer.invoke(IPCHandler.AddShortcut, shortcut),
  removeShortcut: (shortcut: Shortcut) =>
    ipcRenderer.invoke(IPCHandler.RemoveShortcut, shortcut),
  updateShortcut: (shortcut: Shortcut) =>
    ipcRenderer.invoke(IPCHandler.UpdateShortcut, shortcut),
  isDevMode: () => ipcRenderer.invoke(IPCHandler.IsDevMode),
  getBrightness: () => ipcRenderer.invoke(IPCHandler.GetBrightness),
  setBrightness: (brightness: number) =>
    ipcRenderer.invoke(IPCHandler.SetBrightness, brightness),
  getPatches: () => ipcRenderer.invoke(IPCHandler.GetPatches),
  applyPatch: (patchName: string) =>
    ipcRenderer.invoke(IPCHandler.ApplyPatch, patchName),
  validateConfig: (handlerName: string, config: unknown) =>
    ipcRenderer.invoke(IPCHandler.ValidateConfig, handlerName, config),
  getPlaybackHandlerConfig: (handlerName: string) =>
    ipcRenderer.invoke(IPCHandler.GetPlaybackHandlerConfig, handlerName),
  setPlaybackHandlerConfig: (handlerName: string, config: unknown) =>
    ipcRenderer.invoke(
      IPCHandler.SetPlaybackHandlerConfig,
      handlerName,
      config
    ),
  restartPlaybackHandler: () =>
    ipcRenderer.invoke(IPCHandler.RestartPlaybackHandler),
  hasCustomClient: () => ipcRenderer.invoke(IPCHandler.HasCustomClient),
  importCustomClient: () =>
    ipcRenderer.invoke(IPCHandler.ImportCustomClient),
  removeCustomClient: () =>
    ipcRenderer.invoke(IPCHandler.RemoveCustomClient),
  getLogs: () => ipcRenderer.invoke(IPCHandler.GetLogs),
  clearLogs: () => ipcRenderer.invoke(IPCHandler.ClearLogs),
  downloadLogs: () => ipcRenderer.invoke(IPCHandler.DownloadLogs),
  hasCustomScreensaverImage: () =>
    ipcRenderer.invoke(IPCHandler.HasCustomScreensaverImage),
  uploadScreensaverImage: () =>
    ipcRenderer.invoke(IPCHandler.UploadScreensaverImage),
  removeScreensaverImage: () =>
    ipcRenderer.invoke(IPCHandler.RemoveScreensaverImage),
  openDevTools: () => ipcRenderer.invoke(IPCHandler.OpenDevTools),
  getChannel: () => ipcRenderer.invoke(IPCHandler.GetChannel),
  getUpdateState: () => ipcRenderer.invoke(IPCHandler.GetUpdateState),
  checkUpdate: () => ipcRenderer.invoke(IPCHandler.CheckUpdate),
  installUpdate: () => ipcRenderer.invoke(IPCHandler.InstallUpdate),
  openUpdatePage: () => ipcRenderer.invoke(IPCHandler.OpenUpdatePage),
  findOpenPort: () => ipcRenderer.invoke(IPCHandler.FindOpenPort),
  isPortOpen: port => ipcRenderer.invoke(IPCHandler.IsPortOpen, port),
  geocodeLocation: (query: string) =>
    ipcRenderer.invoke(IPCHandler.GeocodeLocation, query),
  testMacro: (macro: unknown) =>
    ipcRenderer.invoke(IPCHandler.TestMacro, macro),
  getMixerTargets: () => ipcRenderer.invoke(IPCHandler.GetMixerTargets),
  validateKeys: (keys: string) =>
    ipcRenderer.invoke(IPCHandler.ValidateKeys, keys),
  getClientConfig: () => ipcRenderer.invoke(IPCHandler.GetClientConfig),
  getMacros: () => ipcRenderer.invoke(IPCHandler.GetMacros),
  hasPreviewClient: () => ipcRenderer.invoke(IPCHandler.HasPreviewClient),
  exportSettings: () => ipcRenderer.invoke(IPCHandler.ExportSettings),
  importSettings: () => ipcRenderer.invoke(IPCHandler.ImportSettings),
  getPreviewConnection: () => ipcRenderer.invoke(IPCHandler.GetPreviewConnection),
  getVlcSettings: () => ipcRenderer.invoke(IPCHandler.GetVlcSettings),
  saveVlcSettings: (s: unknown) => ipcRenderer.invoke(IPCHandler.SaveVlcSettings, s),
  testVlc: (s: unknown) => ipcRenderer.invoke(IPCHandler.TestVlc, s),
  testNotifications: () => ipcRenderer.invoke(IPCHandler.TestNotifications),
  sendTestNotification: () => ipcRenderer.invoke(IPCHandler.SendTestNotification),
  quitApp: () => ipcRenderer.invoke(IPCHandler.QuitApp)
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-expect-error (define in dts)
  window.api = api
}
