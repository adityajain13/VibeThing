import { execFile } from 'child_process'
import path from 'path'
import { log, LogLevel } from './log.js'

export const isWindows = process.platform === 'win32'

interface RunOptions {
  timeoutMs?: number
}

// Runs a program with an argument array (never a shell string). Rejects with the
// program's stderr (or stdout, or the exit error) in the message.
export function run(file: string, args: string[], { timeoutMs = 15000 }: RunOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { windowsHide: true, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          const detail = stderr.trim() || stdout.trim() || error.message
          reject(new Error(`${path.basename(file)} failed: ${detail}`))
          return
        }
        resolve(stdout)
      }
    )
  })
}

// User commands from the settings. Fire and forget: failures are logged, not thrown.
export function runInShell(command: string): void {
  const [file, args] = isWindows
    ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `& ${command}`]]
    : ['/bin/sh', ['-c', command]]
  // no time limit: a macro may start something that runs for hours
  run(file, args, { timeoutMs: 0 }).catch(e => {
    log(`Command failed: ${e instanceof Error ? e.message : String(e)}`, 'run', LogLevel.ERROR)
  })
}

export function lockPc(): Promise<void> {
  if (!isWindows) {
    log('Lock PC is only supported on Windows', 'run', LogLevel.WARN)
    return Promise.resolve()
  }
  return run('rundll32.exe', ['user32.dll,LockWorkStation']).then(
    () => undefined,
    e => {
      log(`Could not lock the PC: ${e instanceof Error ? e.message : String(e)}`, 'run', LogLevel.ERROR)
    }
  )
}

// Extracts a zip with the tool the OS ships: tar.exe on Windows, unzip elsewhere.
export function extractZip(zipPath: string, destDir: string): Promise<void> {
  if (isWindows) {
    const tar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
    return run(tar, ['-xf', zipPath, '-C', destDir], { timeoutMs: 120000 }).then(() => undefined)
  }
  return run('unzip', ['-q', '-o', zipPath, '-d', destDir], { timeoutMs: 120000 }).then(() => undefined)
}
