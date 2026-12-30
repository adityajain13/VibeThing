import React, { useEffect, useState } from 'react'

import Sheet from '@/ui/Sheet.js'
import { closeSheet } from '@/app/nav.js'

import ShortcutForm, { type Shortcut } from './ShortcutForm.js'
import styles from './Shortcuts.module.css'

const MAX_SHORTCUTS = 8

// the picture URL carries a version so a changed picture is not served from the cache
const pictureUrl = (id: string, version: number) => `shortcut://${id}?v=${version}`

interface ShortcutsProps {
  open: boolean
}

/** Up to eight picture buttons for the CarThing. The form is shared by add and edit */
const Shortcuts: React.FC<ShortcutsProps> = ({ open }) => {
  const [list, setList] = useState<Shortcut[] | null>(null)
  const [versions, setVersions] = useState<Record<string, number>>({})
  // null: no form. shortcut null: adding a new one (its picture waits under 'new')
  const [form, setForm] = useState<{ shortcut: Shortcut | null } | null>(null)

  useEffect(() => {
    if (!open) return
    setForm(null)
    window.api.getShortcuts().then(s => setList(s ?? []))
  }, [open])

  function close() {
    // an unsaved new picture is thrown away with the sheet
    if (form && form.shortcut === null) window.api.removeNewShortcutImage()
    closeSheet()
  }

  function onSaved(shortcut: Shortcut) {
    setVersions(v => ({ ...v, [shortcut.id]: Date.now() }))
    setList(current => {
      const items = current ?? []
      return items.some(s => s.id === shortcut.id)
        ? items.map(s => (s.id === shortcut.id ? shortcut : s))
        : [...items, shortcut]
    })
    setForm(null)
  }

  function onDeleted(id: string) {
    setList(current => (current ?? []).filter(s => s.id !== id))
    setForm(null)
  }

  const shown = list ?? []

  return (
    <Sheet open={open} title="Shortcuts" width={560} height={420} onClose={close}>
      <div className={styles.body}>
        {form ? (
          <ShortcutForm
            existing={form.shortcut}
            version={form.shortcut ? (versions[form.shortcut.id] ?? 0) : 0}
            onSaved={onSaved}
            onDeleted={() => onDeleted(form.shortcut?.id ?? '')}
            onCancel={() => setForm(null)}
          />
        ) : (
          <>
            <p className={styles.intro}>
              Up to eight. Pressing one on the CarThing runs its command on this PC.
            </p>
            <div className={styles.grid}>
              {shown.map(shortcut => (
                <button
                  key={shortcut.id}
                  type="button"
                  className={styles.tile}
                  aria-label={`Edit ${shortcut.command}`}
                  onClick={() => setForm({ shortcut })}
                >
                  <img src={pictureUrl(shortcut.id, versions[shortcut.id] ?? 0)} alt="" />
                  <span className={styles.caption}>{shortcut.command}</span>
                </button>
              ))}
              {list && shown.length < MAX_SHORTCUTS ? (
                <button
                  type="button"
                  className={styles.add}
                  aria-label="Add shortcut"
                  onClick={() => setForm({ shortcut: null })}
                >
                  <span className="material-icons" aria-hidden="true">
                    add
                  </span>
                </button>
              ) : null}
            </div>
          </>
        )}
      </div>
    </Sheet>
  )
}

export default Shortcuts
