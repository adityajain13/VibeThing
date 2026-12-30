// utils.ts builds the resource folder from Electron's process.resourcesPath when it loads
if (!('resourcesPath' in process)) {
  Object.defineProperty(process, 'resourcesPath', { value: '/tmp/vibething-test-resources', configurable: true })
}
