import React, { useState } from 'react'

import Button from '@/ui/Button.js'
import Field from '@/ui/Field.js'

import styles from './Shortcuts.module.css'

export interface Shortcut {
  id: string
  command: string
}

interface ShortcutFormProps {
  /** null when adding */
  existing: Shortcut | null
  version: number
  onSaved: (shortcut: Shortcut) => void
  onDeleted: () => void
  onCancel: () => void
}

/** A picture and a command. Save needs both; Delete only when editing */
const ShortcutForm: React.FC<ShortcutFormProps> = ({ existing, version, onSaved, onDeleted, onCancel }) => {
  const [command, setCommand] = useState(existing?.command ?? '')
  const [picture, setPicture] = useState<string | null>(existing ? pictureUrl(existing.id, version) : null)
  const [busy, setBusy] = useState(false)

  async function choosePicture() {
    // a new shortcut's picture waits under 'new' until it is saved
    const res = await window.api.uploadShortcutImage(existing ? existing.id : 'new')
    if (!res) return
    setPicture(pictureUrl(existing ? existing.id : 'new', Date.now()))
  }

  async function save() {
    const text = command.trim()
    if (!text || !picture || busy) return
    setBusy(true)
    if (existing) {
      const shortcut = { id: existing.id, command: text }
      await window.api.updateShortcut(shortcut)
      onSaved(shortcut)
    } else {
      const shortcut = { id: crypto.randomUUID(), command: text }
      await window.api.addShortcut(shortcut)
      onSaved(shortcut)
    }
  }

  async function remove() {
    if (!existing || busy) return
    setBusy(true)
    await window.api.removeShortcut(existing.id)
    onDeleted()
  }

  function cancel() {
    if (!existing) window.api.removeNewShortcutImage()
    onCancel()
  }

  return (
    <div className={styles.form}>
      <h3>{existing ? 'Edit shortcut' : 'New shortcut'}</h3>
      <div className={styles.formRow}>
        <button
          type="button"
          className={styles.picture}
          aria-label={picture ? 'Change picture' : 'Choose picture'}
          onClick={choosePicture}
        >
          {picture ? (
            <img src={picture} alt="" />
          ) : (
            <span className={styles.hint}>
              <span className="material-icons" aria-hidden="true">
                upload
              </span>
              Picture
            </span>
          )}
        </button>
        <div className={styles.commandField}>
          <Field label="Command" htmlFor="shortcut-command" stacked>
            <input
              id="shortcut-command"
              type="text"
              value={command}
              onChange={e => setCommand(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && save()}
            />
          </Field>
        </div>
      </div>

      <footer className={styles.footer}>
        {existing ? (
          <Button variant="delete" icon="delete" onClick={remove} disabled={busy}>
            Delete
          </Button>
        ) : (
          <span />
        )}
        <div className={styles.actions}>
          <Button onClick={cancel} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!command.trim() || !picture || busy} onClick={save}>
            Save
          </Button>
        </div>
      </footer>
    </div>
  )
}

const pictureUrl = (id: string, version: number) => `shortcut://${id}?v=${version}`

export default ShortcutForm
