import type { DocRenameDocType } from '../../../shared/types'
import type { PDFDocumentProxy } from 'pdfjs-dist'

export interface DocLine {
  text: string
  x0: number
  x1: number
  y0: number
  y1: number
  centerY: number
}

export interface OcrPage {
  lines: DocLine[]
  text: string
}

export interface PageData {
  width: number
  height: number
  text: string
  lines: DocLine[]
  rows: string[]
}

export interface SourceBundle {
  normalText: string | null
  deepText: string | null
  ocrText: string | null
  useNormal: boolean
  useDeep: boolean
  useOcr: boolean
}

export interface FieldRule {
  label: string
  extractors: Array<(text: string) => string | null>
  postProcess?: (value: string | null) => string | null
  default: string
}

export type CustomFieldHandler = () => Promise<string | null> | string | null

export interface DocConfig {
  useNormal: boolean
  useDeep: boolean
  useOcr: boolean
  sourceFields?: Record<string, FieldRule>
  customFields?: Record<string, CustomFieldHandler>
  defaults: Record<string, string>
  logFields: Array<[string, string]>
  filenameParts: string[]
}

export interface ReferenceMeta {
  filename: string
  baseName: string
  prefix: string
  dateStr: string
  certNo: string
  productName: string
}

export interface DocContext {
  filePath: string
  fileName: string
  docType: DocRenameDocType
  pdf: PDFDocumentProxy | null
  bundle: SourceBundle
  getPageData: (pageNumber: number) => Promise<PageData>
  getOcrPages: (maxPages?: number) => Promise<OcrPage[]>
  getReference: () => ReferenceMeta | null
  log: (message: string) => void
}
