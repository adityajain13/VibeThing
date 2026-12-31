export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export const DEFAULT_SIZE = { width: 900, height: 670 }
export const MIN_SIZE = { width: 900, height: 560 }

/** How much of the top edge must be on a screen for the window to still be draggable */
const GRIP = { width: 120, height: 40 }

function isRect(value: unknown): value is Rect {
  const r = value as Rect | null
  return !!r && typeof r === 'object' && [r.x, r.y, r.width, r.height].every(n => Number.isFinite(n))
}

/**
 * Where the window opens: as it was left, or the default size in the middle when it was never moved
 * or its screen is gone.
 */
export function restoreBounds(saved: unknown, screens: Rect[]): Partial<Rect> & { width: number; height: number } {
  if (!isRect(saved)) return DEFAULT_SIZE
  const home = screens.find(s => {
    const seen = Math.min(saved.x + saved.width, s.x + s.width) - Math.max(saved.x, s.x)
    return seen >= GRIP.width && saved.y >= s.y - 10 && saved.y + GRIP.height <= s.y + s.height
  })
  if (!home) return DEFAULT_SIZE
  return {
    x: Math.round(saved.x),
    y: Math.round(saved.y),
    width: Math.round(Math.max(MIN_SIZE.width, Math.min(saved.width, home.width))),
    height: Math.round(Math.max(MIN_SIZE.height, Math.min(saved.height, home.height)))
  }
}
