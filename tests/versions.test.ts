import { describe, expect, it } from 'vitest'

import { isNewer } from '../src/main/features/versions'

describe('isNewer', () => {
  it('compares each part as a number, so 0.0.34 is newer than 0.0.33', () => {
    expect(isNewer('0.0.34', '0.0.33')).toBe(true)
  })

  it('compares numbers, not text, so 0.0.10 is newer than 0.0.9', () => {
    expect(isNewer('0.0.10', '0.0.9')).toBe(true)
    expect(isNewer('0.0.9', '0.0.10')).toBe(false)
  })

  it('is false for an equal version', () => {
    expect(isNewer('1.2.3', '1.2.3')).toBe(false)
  })

  it('is false for an older version', () => {
    expect(isNewer('0.0.32', '0.0.33')).toBe(false)
  })

  it('accepts a leading v on either side', () => {
    expect(isNewer('v0.0.34', '0.0.33')).toBe(true)
    expect(isNewer('0.0.34', 'v0.0.33')).toBe(true)
    expect(isNewer('v1.0.0', 'v1.0.0')).toBe(false)
  })

  it('treats a missing part as zero', () => {
    expect(isNewer('1.1', '1.0.0')).toBe(true)
    expect(isNewer('1.0', '1.0.0')).toBe(false)
  })

  it('is false for a pre-release candidate', () => {
    expect(isNewer('0.0.34-beta.1', '0.0.33')).toBe(false)
  })

  it('is false for text that is not a version', () => {
    expect(isNewer('latest', '0.0.33')).toBe(false)
    expect(isNewer('0.0.34', 'garbage')).toBe(false)
    expect(isNewer('', '0.0.33')).toBe(false)
  })
})
