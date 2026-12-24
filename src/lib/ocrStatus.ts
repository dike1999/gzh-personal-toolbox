const active = new Set<string>()
const listeners = new Set<() => void>()

export function setOcrBooting(source: string, booting: boolean): void {
  if (booting) {
    if (active.has(source)) return
    active.add(source)
  } else if (!active.delete(source)) {
    return
  }
  for (const listener of listeners) listener()
}

export function isOcrBooting(source?: string): boolean {
  return source ? active.has(source) : active.size > 0
}

export function subscribeOcrBooting(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
