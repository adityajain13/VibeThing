import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'

import Button from '@/ui/Button.js'
import ui from '@/ui/ui.module.css'
import { useSetting } from '@/hooks/useSetting.js'

import styles from './Settings.module.css'

// within this many pixels of the bottom, new lines keep the view at the bottom
const AT_BOTTOM = 24

/** The app's log, refreshed every second while Settings is open. Level, clear and save */
const LogsSection: React.FC = () => {
  const [level, setLevel, levelLoaded] = useSetting<number>('logLevel', 1)
  const [lines, setLines] = useState<string[]>([])
  const box = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)

  useEffect(() => {
    let alive = true
    const pull = async () => {
      const next = await window.api.getLogs()
      if (alive) setLines(next)
    }
    pull()
    const timer = setInterval(pull, 1000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])

  // keep the scroll position, unless the view was at the bottom
  useLayoutEffect(() => {
    const el = box.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [lines])

  function onScroll() {
    const el = box.current
    if (el) pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < AT_BOTTOM
  }

  async function clear() {
    await window.api.clearLogs()
    setLines([])
  }

  return (
    <div className={styles.logs}>
      <div className={styles.logHeader}>
        <p className={ui.label}>Logs</p>
        <div className={styles.logActions}>
          {levelLoaded ? (
            <>
              <label htmlFor="log-level" className={ui.note}>
                Log level
              </label>
              <select id="log-level" className={ui.select} value={level} onChange={e => setLevel(Number(e.target.value))}>
                <option value={0}>Debug</option>
                <option value={1}>Info</option>
                <option value={2}>Warn</option>
                <option value={3}>Error</option>
              </select>
            </>
          ) : null}
          <Button variant="delete" icon="delete_forever" onClick={clear}>
            Clear
          </Button>
          <Button icon="download" onClick={() => window.api.downloadLogs()}>
            Save
          </Button>
        </div>
      </div>
      <div ref={box} className={styles.logBox} role="log" aria-label="Log lines" tabIndex={0} onScroll={onScroll}>
        {lines.length === 0 ? <p className={styles.logEmpty}>No log lines yet.</p> : null}
        {lines.map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </div>
    </div>
  )
}

export default LogsSection
