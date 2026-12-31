import { useEffect, useState } from 'react'

/** Keeps the last value for a moment after it becomes null, so what shows it can animate away */
export function useLinger<T>(value: T | null, ms: number): { value: T | null; leaving: boolean } {
  const [kept, setKept] = useState(value)
  if (value !== null && value !== kept) setKept(value)

  const leaving = value === null && kept !== null
  useEffect(() => {
    if (!leaving) return
    const timer = setTimeout(() => setKept(null), ms)
    return () => clearTimeout(timer)
  }, [leaving, ms])

  return { value: value ?? kept, leaving }
}
