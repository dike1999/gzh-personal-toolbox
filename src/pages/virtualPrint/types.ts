import type { PdfBatchResult, PdfOutputMode } from '../../shared/types'

export interface RunRecord {
  id: string
  at: number
  batch: PdfBatchResult
  outputMode: PdfOutputMode
  suffix: string
  outputDir: string
}
