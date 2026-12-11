export interface PdfFileInfo {
  path: string
  name: string
  size: number
  relativePath?: string
}

export type PdfErrorCode =
  | 'encrypted'
  | 'invalid'
  | 'io'
  | 'unknown'

export type PdfCheckStatus = 'ok' | 'warn' | 'info' | 'error'

export interface PdfCheck {
  id: string
  label: string
  status: PdfCheckStatus
  detail: string
}

export interface PdfRunResult {
  inputPath: string
  outputPath: string
  outputName: string
  pageCount: number
  hasSignature: boolean
  outputHasSignature: boolean
  detectedAnnotations: number
  detectedAnnotationPages: number[]
  removedAnnotations: number
  removedAnnotationPages: number[]
  remainingAnnotations: number
  detectedLayers: string[]
  disabledLayers: string[]
  enabledLayers: string[]
  checks: PdfCheck[]
  durationMs: number
  outputBytes: number
}

export interface PdfInspectResult {
  pageCount: number
  fileSize: number
  hasSignature: boolean
}

export type PdfOutputMode = 'overwrite' | 'suffix'

export interface PdfOutputOptions {
  outputMode: PdfOutputMode
  suffix: string
  outputDir?: string
}

export interface PdfBatchItem {
  inputPath: string
  inputName: string
  ok: boolean
  outputPath?: string
  result?: PdfRunResult
  code?: PdfErrorCode
  message?: string
}

export interface PdfBatchResult {
  total: number
  succeeded: number
  failed: number
  items: PdfBatchItem[]
  durationMs: number
}

export interface PdfBatchProgress {
  done: number
  total: number
  currentName: string
}

export interface RenamePair {
  from: string
  to: string
}

export interface RenameItemResult {
  from: string
  to: string
  ok: boolean
  message?: string
}

export interface RenameResult {
  total: number
  renamed: number
  failed: number
  items: RenameItemResult[]
}

export type RenameResponse =
  | { ok: true; result: RenameResult }
  | { ok: false; code: PdfErrorCode; message: string }

export type WatermarkLayoutMode = 'center' | 'position' | 'tile' | 'custom'

export type WatermarkPosition =
  | 'top-left'
  | 'top'
  | 'top-right'
  | 'left'
  | 'center'
  | 'right'
  | 'bottom-left'
  | 'bottom'
  | 'bottom-right'

export interface WatermarkImage {
  dataUrl: string
  widthPt: number
  heightPt: number
  opacity: number
  rotation: number
  label: string
}

export interface WatermarkLayout {
  mode: WatermarkLayoutMode
  position?: WatermarkPosition
  rows?: number
  cols?: number
  xPct?: number
  yPct?: number
}

export interface WatermarkOptions {
  outputMode: 'overwrite' | 'suffix'
  suffix: string
  outputDir: string
  pageRange: 'all' | 'odd' | 'even' | 'custom'
  customPages: string
  editable: boolean
  watermark: WatermarkImage
  layout: WatermarkLayout
}

export interface WatermarkItemResult {
  inputPath: string
  inputName: string
  ok: boolean
  outputPath?: string
  pages?: number
  message?: string
}

export interface WatermarkResult {
  total: number
  succeeded: number
  failed: number
  items: WatermarkItemResult[]
  durationMs: number
}

export type WatermarkResponse =
  | { ok: true; result: WatermarkResult }
  | { ok: false; code: PdfErrorCode; message: string }

export interface PdfFolderPickResult {
  canceled: boolean
  folderPath: string
  files: PdfFileInfo[]
}

export type PdfInspectResponse =
  | { ok: true; result: PdfInspectResult }
  | { ok: false; code: PdfErrorCode; message: string }

export type PdfRunResponse =
  | { ok: true; result: PdfRunResult }
  | { ok: false; code: PdfErrorCode; message: string }

export type PdfBatchResponse =
  | { ok: true; result: PdfBatchResult }
  | { ok: false; code: PdfErrorCode; message: string }

export interface PdfApi {
  pickFiles: () => Promise<PdfFileInfo[]>
  pickFolder: () => Promise<PdfFolderPickResult>
  pickOutputDir: () => Promise<string | null>
  inspect: (targetPath: string) => Promise<PdfInspectResponse>
  runBatch: (
    inputPaths: string[],
    options: PdfOutputOptions,
  ) => Promise<PdfBatchResponse>
  onBatchProgress: (handler: (progress: PdfBatchProgress) => void) => () => void
  rename: (pairs: RenamePair[]) => Promise<RenameResponse>
  runWatermark: (
    inputPaths: string[],
    options: WatermarkOptions,
  ) => Promise<WatermarkResponse>
  onWatermarkProgress: (
    handler: (progress: PdfBatchProgress) => void,
  ) => () => void
  readPdf: (targetPath: string) => Promise<Uint8Array | null>
  preview: (targetPath: string) => Promise<void>
  print: (targetPath: string) => Promise<void>
  showInFolder: (targetPath: string) => Promise<void>
  openPath: (targetPath: string) => Promise<void>
}

export type DocRenameDocType =
  | '受理通知书'
  | '缴费通知书'
  | '受理补正通知书'
  | '审评补正通知书'
  | '变更批件'
  | '注册证'
  | '预审查意见记录表'
  | '技术要求变更对比表'
  | '技术要求'
  | '未知'
  | '冲突'

export interface DocRenameFileInfo {
  path: string
  name: string
  size: number
  relativePath?: string
}

export interface DocRenamePickResult {
  canceled: boolean
  folderPath: string
  files: DocRenameFileInfo[]
}

export interface DocRenameResult {
  originalFilename: string
  docType: DocRenameDocType
  idValue: string
  nameValue: string
  dateValue: string
  newFilename: string
  success: boolean
  failureReason: string
  errorCategory: string
  qrCheckResult: string
  qrCheckReason: string
  processedAt: string
}

export interface DocRenameRenameItem {
  from: string
  to: string
  ok: boolean
  finalName?: string
  message?: string
}

export interface DocRenameRenameResult {
  total: number
  renamed: number
  failed: number
  items: DocRenameRenameItem[]
  folderRenamed?: string
}

export interface DocRenamePageCheck {
  pageLoaded: boolean
  httpStatus: number | ''
  finalUrl: string
  containsTarget: boolean
  matchedSnippet: string
  error: string
}

export interface DocRenameReportResponse {
  ok: boolean
  path?: string
  message?: string
}

export interface DocRenameApi {
  pickFolder: () => Promise<DocRenamePickResult>
  readFile: (targetPath: string) => Promise<Uint8Array | null>
  rename: (targets: Array<{ from: string; toName: string }>) => Promise<DocRenameRenameResult>
  renameFolders: (folderPaths: string[]) => Promise<Array<{ from: string; to: string }>>
  exportReport: (
    folderPath: string,
    rows: DocRenameResult[],
  ) => Promise<DocRenameReportResponse>
  fetchPage: (url: string, targetText: string) => Promise<DocRenamePageCheck>
  abortFetch: () => Promise<void>
  showInFolder: (targetPath: string) => Promise<void>
}
