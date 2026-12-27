import type { CompareIdentityFields } from '../../shared/types'

export type { CompareIdentityFields }

export type FieldSourceMode = 'auto' | 'a' | 'b' | 'manual'

export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface TextRun {
  id: string
  text: string
  box: Box
  source: 'text' | 'ocr'
  score: number
  group?: string
}

export interface CheckboxModel {
  id: string
  box: Box
  checked: boolean
  source: 'vector' | 'image'
}

export interface HLine {
  y: number
  x0: number
  x1: number
}

export interface ImageRegion {
  box: Box
  imageWidth: number
  imageHeight: number
  objectId: string
  hasInk?: boolean
}

export interface PageData {
  page: number
  width: number
  height: number
  runs: TextRun[]
  checkboxes: CheckboxModel[]
  highlights: Box[]
  hLines: HLine[]
}

export interface DocumentData {
  name: string
  path: string
  pages: PageData[]
}

export interface CharBox {
  ch: string
  box: Box
  virtual?: boolean
}

export interface FieldModel {
  id: string
  page: number
  box: Box
  label: string
  labelBox?: Box
  labelText?: string
  labelHasOcr?: boolean
  chars: CharBox[]
  text: string
  role: 'value' | 'fixed'
  hasOcr: boolean
  valueStart: number
  ocrScore: number
}

export interface CheckboxField {
  id: string
  page: number
  box: Box
  checked: boolean
  label: string
  hasOcr: boolean
  role: 'value' | 'fixed'
  ocrScore: number
}

export interface FieldRegion {
  box: Box
  hitBox: Box
  role: 'value' | 'fixed'
  kind: 'field' | 'checkbox'
}

export interface CalibrationRegion {
  page: number
  x0: number
  y0: number
  x1: number
  y1: number
  role: 'value' | 'fixed'
  pageWidth: number
  pageHeight: number
}

export interface PageFields {
  page: number
  fields: FieldModel[]
  checkboxes: CheckboxField[]
}

export type DiffType = '漏填' | '多填' | '文字不符' | '空格符号不符' | '勾选不符'
export type SpanKind = 'equal' | 'removed' | 'added' | 'replace' | 'space'
export type OverlayKind = 'removed' | 'added' | 'replace' | 'space' | 'checkbox'

export interface DiffSpan {
  kind: SpanKind
  text: string
}

export interface OverlayMark {
  box: Box
  kind: OverlayKind
  isFilled?: boolean
}

export interface DiffItem {
  id: string
  page: number
  pages?: number[]
  location: string
  type: DiffType
  isFilled: boolean
  highlighted: boolean
  hasOcr: boolean
  lowConfidence?: boolean
  matchUncertain?: boolean
  aText: string
  bText: string
  aSpans: DiffSpan[]
  bSpans: DiffSpan[]
  reason: string
  rectA?: Box
  rectB?: Box
  marksA: OverlayMark[]
  marksB: OverlayMark[]
  orderY: number
  orderX: number
}

export interface CompareResult {
  pageCount: number
  pageCountA: number
  pageCountB: number
  pageSizesA: Array<{ width: number; height: number }>
  pageSizesB: Array<{ width: number; height: number }>
  pageNumbersA: Array<number | null>
  pageNumbersB: Array<number | null>
  highlightsA: Box[][]
  highlightsB: Box[][]
  fieldRegionsA: FieldRegion[][]
  fieldRegionsB: FieldRegion[][]
  diffs: DiffItem[]
  pageDiffCounts: number[]
  ocrRegions: number
  warnings: string[]
  identityA: CompareIdentityFields
  identityB: CompareIdentityFields
}
