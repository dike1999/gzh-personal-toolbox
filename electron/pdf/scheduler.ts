import { availableParallelism, freemem, loadavg } from 'node:os'

const MB = 1024 * 1024

export function capacity(bytes: number, cores = availableParallelism(), free = freemem(), load = loadavg()[0]) {
  const cpu = Math.max(1, Math.min(3, cores - 1, Math.ceil(cores - load)))
  const memory = Math.floor(free / Math.max(256 * MB, bytes * 12))
  return Math.max(1, Math.min(cpu, memory, bytes >= 48 * MB ? 1 : 3))
}

export class PauseGate {
  private release?: () => void
  private blocked?: Promise<void>
  elapsed = 0
  private since = 0

  get paused() { return !!this.blocked }
  set(paused: boolean) {
    if (this.paused === paused) return
    if (paused) {
      this.since = Date.now()
      this.blocked = new Promise<void>(resolve => { this.release = resolve })
    } else {
      this.elapsed += Date.now() - this.since
      this.blocked = undefined
      this.release?.()
    }
  }

  async wait(signal: AbortSignal) {
    const abort = () => this.set(false)
    while (!signal.aborted && this.blocked) {
      signal.addEventListener('abort', abort, { once: true })
      await this.blocked
      signal.removeEventListener('abort', abort)
    }
  }
}

export async function schedule<T>(
  files: T[], signal: AbortSignal, gate: PauseGate, size: (file: T) => number,
  work: (file: T, concurrency: number) => Promise<void>,
) {
  const active = new Map<Promise<void>, number>()
  let failure: unknown
  try {
    for (const file of files) {
      const bytes = size(file)
      while (!signal.aborted) {
        await gate.wait(signal)
        if (signal.aborted) break
        if (failure) throw failure
        const limit = capacity(Math.max(bytes, ...active.values()))
        if (active.size < limit) {
          const task = work(file, limit).catch(error => { failure = error }).finally(() => active.delete(task))
          active.set(task, bytes)
          break
        }
        await Promise.race(active.keys())
      }
      if (signal.aborted) break
    }
  } finally {
    await Promise.allSettled(active.keys())
  }
  if (failure) throw failure
}
