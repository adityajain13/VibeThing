import crypto from 'crypto'

const BROWSER = /firefox|chrome|msedge|opera|brave|vivaldi|^308046B0AF4A39CB$/i

/**
 * Some sites (Floatplane) never give the browser a cover, so the browser keeps
 * showing the previous video's. In a browser, a new title with the exact same
 * cover as the last title means it's stale: show no cover rather than the wrong one.
 */
export class StaleCoverGuard {
  private last: { title: string; hash: string } | null = null

  filter(image: Buffer | null, title: string, sourceApp: string | null): Buffer | null {
    if (!image) return null
    const hash = crypto.createHash('sha1').update(image).digest('hex')
    const prev = this.last
    const inBrowser = BROWSER.test(sourceApp ?? '')
    if (inBrowser && prev && prev.title !== title && prev.hash === hash) return null
    if (!prev || prev.title !== title || prev.hash !== hash) this.last = { title, hash }
    return image
  }
}
