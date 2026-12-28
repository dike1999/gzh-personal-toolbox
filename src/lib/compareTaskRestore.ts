type RestoreListener = (id: string) => void

let pending: string | null = null
const listeners = new Set<RestoreListener>()

export function requestCompareRestore(id: string) {
  if (!id) return
  if (listeners.size > 0) {
    pending = null
    listeners.forEach((listener) => listener(id))
    return
  }
  pending = id
}

export function consumeCompareRestore(): string | null {
  const id = pending
  pending = null
  return id
}

export function subscribeCompareRestore(listener: RestoreListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
