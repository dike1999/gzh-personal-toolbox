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
  preview: (targetPath: string) => Promise<void>
  print: (targetPath: string) => Promise<void>
  showInFolder: (targetPath: string) => Promise<void>
  openPath: (targetPath: string) => Promise<void>
}
