import { describe, expect, it } from 'vitest'
import { DEFAULT_SIZE, MIN_SIZE, restoreBounds } from '../src/main/windowBounds.js'

const main = { x: 0, y: 0, width: 1920, height: 1040 }
const left = { x: -2560, y: 0, width: 2560, height: 1400 }

describe('restoreBounds', () => {
  it('opens at the default size when nothing usable was saved', () => {
    for (const bad of [null, 'x', {}, { x: 1, y: 2, width: null, height: 5 }]) {
      expect(restoreBounds(bad, [main])).toEqual(DEFAULT_SIZE)
    }
  })

  it('goes back to where it was, also on a second screen', () => {
    const saved = { x: -1500, y: 200, width: 1200, height: 800 }
    expect(restoreBounds(saved, [main, left])).toEqual(saved)
  })

  it('does not open on a screen that is gone, or with its top edge out of reach', () => {
    expect(restoreBounds({ x: -1500, y: 200, width: 1200, height: 800 }, [main])).toEqual(DEFAULT_SIZE)
    expect(restoreBounds({ x: 100, y: -400, width: 1200, height: 800 }, [main])).toEqual(DEFAULT_SIZE)
    expect(restoreBounds({ x: 100, y: 1030, width: 1200, height: 800 }, [main])).toEqual(DEFAULT_SIZE)
  })

  it('keeps the size within the screen and above the minimum', () => {
    expect(restoreBounds({ x: 0, y: 0, width: 5000, height: 100 }, [main])).toEqual({ x: 0, y: 0, width: 1920, height: MIN_SIZE.height })
  })
})
