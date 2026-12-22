import type { PdfOutputOptions, WatermarkOptions, PdfBatchItem, WatermarkItemResult, PdfInspectResult } from '../../src/shared/types'
import { inspectPdf, processPdfTo } from './processor.ts'
import { processWatermarkPdf } from './watermark.ts'
import { assembleCiphertextPdf } from '../ciphertext/assemble.ts'

export type Options = PdfOutputOptions | WatermarkOptions
export type Item = PdfBatchItem & WatermarkItemResult
export interface Plan {
  input: string
  output: string
  source: string
  signed: boolean
  pages: number
}
type Job = { type: 'inspect'; input: string }
  | { type: 'write'; plan: Plan; options: Options; backup: boolean }
  | { type: 'assemble'; args: Parameters<typeof assembleCiphertextPdf> }
type Results = {
  inspect: PdfInspectResult
  write: Partial<Item>
  assemble: Awaited<ReturnType<typeof assembleCiphertextPdf>>
}
export type Execute = <T extends Job>(job: T, signal: AbortSignal) => Promise<Results[T['type']]>

export async function operate(job: Job, signal: Pick<AbortSignal, 'throwIfAborted'>) {
  signal.throwIfAborted()
  if (job.type === 'inspect') return inspectPdf(job.input)
  if (job.type === 'assemble') return assembleCiphertextPdf(...job.args)
  const { input, output, source, signed } = job.plan
  const guard = { signal, source, backup: job.backup, allowSigned: signed }
  if ('watermark' in job.options) return processWatermarkPdf(input, output, job.options, guard)
  const result = await processPdfTo(input, output, guard)
  return { result, backupPath: result.backupPath }
}
