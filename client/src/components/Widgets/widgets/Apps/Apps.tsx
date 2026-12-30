import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'

import { send, useLink, useMessage } from '@/lib/link.ts'
import { useChoice, useOption, useSlider } from '@/lib/useOption.ts'
import { useRowFocus } from '@/lib/useRowFocus.ts'

import BaseWidget from '../BaseWidget/BaseWidget.tsx'

import styles from './Apps.module.css'

interface App {
  id: string
  /** what the desktop app sends */
  command?: string
  path?: string
}

/** Shortcuts only store a command; show the program's name */
function appLabel(command: string) {
  const first = command.split('\n')[0].trim()
  const m = first.match(/^"([^"]+)"|^'([^']+)'|^(\S+)/)
  const exe = m ? (m[1] ?? m[2] ?? m[3]) : first
  const file = exe.split(/[\\/]/).pop() ?? exe
  const name = file.replace(/\.(exe|lnk|app|bat|cmd)$/i, '') || 'App'
  return name.charAt(0).toUpperCase() + name.slice(1)
}

const Apps: React.FC = () => {
  const { ready } = useLink()
  const rowRef = useRef<HTMLDivElement>(null)
  useRowFocus(rowRef)

  const [apps, setApps] = useState<App[] | null>(null)
  const [images, setImages] = useState<Record<string, string>>({})

  useEffect(() => {
    if (ready) send('apps')
  }, [ready])

  useMessage('apps', (data, action) => {
    if (action === 'image') {
      const { id, image } = data as { id: string; image: string }
      setImages(i => ({ ...i, [id]: image }))
      return
    }
    if (action) return
    const list = data as App[]
    setApps(list)
    for (const app of list) send('apps', app.id, 'image')
  })

  function openApp(id: string) {
    send('apps', id, 'open')
  }

  const iconSize = useSlider('apps', 'iconSize')
  const spacing = useSlider('apps', 'spacing')
  const shape = useChoice('apps', 'shape')
  const showNames = useOption('apps', 'showNames')
  const vars = {
    '--app-icon': `${Math.round(56 * (iconSize / 100))}px`,
    '--app-gap': `${Math.round(5 * (spacing / 100))}px`,
    '--app-pad': `${Math.round(10 * (spacing / 100))}px`
  } as React.CSSProperties

  return (
    <BaseWidget className={styles.apps} ref={rowRef} style={vars} data-shape={shape} data-names={showNames}>
      {apps ? (
        apps.length > 0 ? (
          apps.map(app => {
            const label = appLabel(app.command ?? app.path ?? '')
            return (
              <div
                className={styles.app}
                data-item
                tabIndex={-1}
                key={app.id}
                onKeyDown={(e: KeyboardEvent) => {
                  if (e.key === 'Enter') {
                    e.stopPropagation()
                    openApp(app.id)
                  }
                }}
                onClick={() => openApp(app.id)}
              >
                {images[app.id] ? (
                  <img src={images[app.id]} alt="" />
                ) : (
                  <span className={styles.letter}>{label.charAt(0)}</span>
                )}
                {showNames && <p className={styles.name}>{label}</p>}
              </div>
            )
          })
        ) : (
          <div className={styles.empty}>
            <span className="material-icons">workspaces</span>
            <p className={styles.title}>Nothing here yet!</p>
            <p className={styles.note}>Use the desktop app to add shortcuts.</p>
          </div>
        )
      ) : null}
    </BaseWidget>
  )
}

export default Apps
