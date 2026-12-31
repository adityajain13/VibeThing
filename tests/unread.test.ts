import { describe, expect, it } from 'vitest'

import { UnreadTracker } from '../src/main/features/widgets/unread'

const list = (...items: string[]) =>
  items.map(i => ({ key: i, sender: i.replace(/\d+$/, '') }))

describe('UnreadTracker', () => {
  it('counts messages and lists each sender once, newest first', () => {
    const t = new UnreadTracker()
    t.update(list('Bob1', 'John1', 'Bob2'))
    expect(t.current.count).toBe(3)
    t.update(list('Bob1', 'John1', 'Bob2', 'Alex1'))
    expect(t.current).toMatchObject({ count: 4 })
    expect(t.current.senders[0]).toBe('Alex')
    t.update(list('Bob1', 'John1', 'Bob2', 'Alex1', 'John2'))
    expect(t.current.senders[0]).toBe('John')
  })

  it('keeps counting when the browser replaces a chat’s notification', () => {
    const t = new UnreadTracker()
    t.update(list('Bob1'))
    t.update(list('Bob2'))
    // removed first and added on the next read
    t.update([])
    t.update(list('Bob3'))
    expect(t.current).toEqual({ count: 3, senders: ['Bob'] })
  })

  it('goes down when some are read, and drops a sender when all are', () => {
    const t = new UnreadTracker()
    t.update(list('Bob1', 'Bob2', 'Alex1'))
    t.update(list('Bob1', 'Alex1'))
    expect(t.current.count).toBe(2)
    t.update(list('Alex1'))
    t.update(list('Alex1'))
    expect(t.current).toEqual({ count: 1, senders: ['Alex'] })
  })

  it('does not bring back what was cleared', () => {
    const t = new UnreadTracker()
    t.update(list('Bob1'))
    t.clear()
    t.update(list('Bob1'))
    expect(t.current.count).toBe(0)
    t.update(list('Bob1', 'Bob2'))
    expect(t.current).toEqual({ count: 1, senders: ['Bob'] })
  })

  it('can keep senders until they are cleared', () => {
    const t = new UnreadTracker()
    t.update(list('Bob1'), true)
    for (let i = 0; i < 5; i++) t.update([], true)
    expect(t.current).toEqual({ count: 1, senders: ['Bob'] })
    t.clear()
    expect(t.current.count).toBe(0)
  })
})
