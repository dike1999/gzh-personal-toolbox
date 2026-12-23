import { Worker } from 'node:worker_threads'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Execute } from './operation.ts'
import { PdfProcessError } from './processor.ts'

const idle = new Map<Worker, NodeJS.Timeout>()
const waiting: Array<() => void> = []
let active = 0
export const maxWorkers = 3

function retire(worker: Worker) {
  clearTimeout(idle.get(worker))
  idle.delete(worker)
  void worker.terminate()
}

async function execute(job: Parameters<Execute>[0], signal: AbortSignal) {
  if (active >= maxWorkers) await new Promise<void>(resolve => waiting.push(resolve))
  else active++
  try {
    signal.throwIfAborted()
    const cached = idle.keys().next().value
    const worker = cached ?? new Worker(path.join(path.dirname(fileURLToPath(import.meta.url)), 'pdfWorker.js'))
    if (!cached) {
      worker.on('error', () => retire(worker))
      worker.on('exit', () => {
        clearTimeout(idle.get(worker))
        idle.delete(worker)
      })
    }
    clearTimeout(idle.get(worker))
    idle.delete(worker)
    const cancel = new Int32Array(new SharedArrayBuffer(4))
    const abort = () => Atomics.store(cancel, 0, 1)
    signal.addEventListener('abort', abort, { once: true })
    return await new Promise((resolve, reject) => {
      function cleanup() {
        worker.off('error', failed)
        worker.off('exit', failed)
        worker.off('message', received)
      }
      function failed() {
        cleanup()
        reject(new PdfProcessError('io', '后台处理意外终止，请核对输出文件'))
      }
      function received(reply: { code?: import('../../src/shared/types').PdfErrorCode; message: string; result?: unknown }) {
        cleanup()
        idle.set(worker, setTimeout(() => retire(worker), 30000))
        if (reply.code) reject(new PdfProcessError(reply.code, reply.message))
        else resolve(reply.result)
      }
      worker.once('error', failed)
      worker.once('exit', failed)
      worker.once('message', received)
      try {
        worker.postMessage({ job, cancel })
      } catch {
        retire(worker)
        failed()
      }
    }).finally(() => signal.removeEventListener('abort', abort))
  } finally {
    const next = waiting.shift()
    if (next) next()
    else active--
  }
}
export const executeInWorker = execute as Execute
