import { parentPort } from 'node:worker_threads'
import { operate } from './operation.ts'
import { PdfProcessError } from './processor.ts'

parentPort!.on('message', async ({ job, cancel }) => {
  try {
    const result = await operate(job, {
      throwIfAborted() {
        if (Atomics.load(cancel, 0)) throw new Error('已取消')
      },
    })
    parentPort!.postMessage({ result })
  } catch (error) {
    parentPort!.postMessage(error instanceof PdfProcessError
      ? { code: error.code, message: error.message }
      : { code: 'io', message: '文件读写或校验失败，请检查文件与目录权限' })
  }
})
