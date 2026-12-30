import { useCallback, useEffect, useState } from 'react'

/**
 * One stored setting. `fallback` is used until the stored value loads, and
 * whenever nothing is stored. Returns the value, a setter and whether it has loaded.
 */
export function useSetting<T>(key: string, fallback: T): [T, (value: T) => void, boolean] {
  const [value, setValue] = useState<T>(fallback)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let current = true
    window.api.getStorageValue(key).then(stored => {
      if (!current) return
      setValue(stored === null || stored === undefined ? fallback : (stored as T))
      setLoaded(true)
    })
    return () => {
      current = false
    }
    // the fallback is only for the first read of this key
  }, [key])

  const set = useCallback(
    (next: T) => {
      setValue(next)
      window.api.setStorageValue(key, next)
    },
    [key]
  )

  return [value, set, loaded]
}
