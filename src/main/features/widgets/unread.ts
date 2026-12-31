/**
 * Works out who has unread messages from the notifications Windows still holds.
 * No Electron or database imports, so this is easy to test.
 */

export interface Unread {
  count: number
  /** The most recent sender first */
  senders: string[]
}

/** One notification that is in Windows' list right now */
export interface Present {
  key: string
  sender: string
}

interface Sender {
  count: number
  /** Its notifications that are still in Windows' list */
  keys: Set<string>
  /** Reads in a row without any */
  missed: number
}

/** A browser can replace a notification by removing it first, so one empty read does not count */
const GONE_AFTER_READS = 2

export class UnreadTracker {
  // in order of the latest message, the newest last
  private senders = new Map<string, Sender>()
  private cleared = new Set<string>()

  /**
   * Takes what Windows holds now, oldest first. With `keep`, senders stay until clear() is called
   * even when their notifications are gone.
   */
  update(present: Present[], keep = false): void {
    const now = new Map<string, Set<string>>()
    const all = new Set(present.map(p => p.key))
    for (const key of [...this.cleared]) if (!all.has(key)) this.cleared.delete(key)

    for (const { key, sender } of present) {
      if (this.cleared.has(key)) continue
      now.set(sender, (now.get(sender) ?? new Set()).add(key))
    }

    for (const [name, keys] of now) {
      const known = this.senders.get(name)
      if (!known) {
        this.senders.set(name, { count: keys.size, keys, missed: 0 })
        continue
      }
      const added = [...keys].filter(k => !known.keys.has(k)).length
      const gone = [...known.keys].filter(k => !keys.has(k)).length
      // Browsers often keep one notification per chat and replace it, so one gone and one new is
      // one more message. More gone than new means some were read.
      const read = keep ? 0 : Math.max(0, gone - added)
      known.count = Math.max(keys.size, known.count + added - read)
      known.keys = keys
      known.missed = 0
      if (added > 0) {
        this.senders.delete(name)
        this.senders.set(name, known)
      }
    }

    for (const [name, known] of this.senders) {
      if (now.has(name)) continue
      if (keep) known.keys = new Set()
      else if (++known.missed >= GONE_AFTER_READS) this.senders.delete(name)
    }
  }

  /** Everything counts as read; the same notifications do not come back */
  clear(): void {
    for (const { keys } of this.senders.values()) keys.forEach(k => this.cleared.add(k))
    this.senders.clear()
  }

  get current(): Unread {
    let count = 0
    for (const s of this.senders.values()) count += s.count
    return { count, senders: [...this.senders.keys()].reverse() }
  }
}
