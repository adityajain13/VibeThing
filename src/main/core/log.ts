import fs from 'fs'
import { userFile } from './paths.js'

export enum LogLevel {
  DEBUG,
  INFO,
  WARN,
  ERROR
}

const LEVEL_NAMES = ['DEBUG', 'INFO', 'WARN', 'ERROR']
const MAX_LINES = 1000
const MAX_BYTES = 5 * 1024 * 1024

const lines: string[] = []
let minLevel = LogLevel.INFO

export function setLogLevel(level: LogLevel): void {
  minLevel = level
}

export function getLogLevel(): LogLevel {
  return minLevel
}

export function recentLogs(): string[] {
  return lines.slice()
}

// Clears what the Developer page shows. The file on disk is kept for support.
export function clearLogs(): void {
  lines.length = 0
}

function clock(): string {
  const d = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

function rotateIfBig(file: string): void {
  try {
    if (fs.statSync(file).size > MAX_BYTES) {
      fs.renameSync(file, userFile('vibething.old.log'))
    }
  } catch {
    // no file yet, or it cannot be checked: write anyway
  }
}

function writeToFile(line: string): void {
  try {
    const file = userFile('vibething.log')
    rotateIfBig(file)
    fs.appendFileSync(file, line + '\n')
  } catch {
    // logging must never take the app down
  }
}

export function log(text: string, scope?: string, level: LogLevel = LogLevel.INFO): void {
  if (level < minLevel) return
  const head = `[${clock()}] ${LEVEL_NAMES[level]}${scope ? ` <${scope}>:` : ''}`
  const line = `${head} ${text}`
  lines.push(line)
  if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES)
  writeToFile(line)
}
