import { useEffect, useState } from 'react'

export function usePreference<T>(name: string, initial: T, valid?: (value: T) => boolean) {
  const key = 'toolbox.' + name
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
      return saved != null && typeof saved === typeof initial && (!valid || valid(saved)) ? saved : initial
    } catch {
      return initial
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      // Preferences are optional when storage is unavailable.
    }
  }, [key, value])
  return [value, setValue] as const
}
