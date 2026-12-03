export interface PdfFileInfo {
  path: string
  name: string
  size: number
}

export type PdfErrorCode =
  | 'encrypted'
  | 'signed'
  | 'needs-review'
  | 'invalid'
  | 'io'
  | 'unknown'

export interface PdfRunResult {
  inputPath: string
  outputPath: string
  outputName: string
  pageCount: number
  removedAnnotations: number
  removedAnnotationPages: number[]
  disabledLayers: string[]
  durationMs: number
  outputBytes: number
}

export interface PdfInspectResult {
  pageCount: number
  fileSize: number
}

export type PdfInspectResponse =
  | { ok: true; result: PdfInspectResult }
  | { ok: false; code: PdfErrorCode; message: string }

export type PdfRunResponse =
  | { ok: true; result: PdfRunResult }
  | { ok: false; code: PdfErrorCode; message: string }

export interface PdfApi {
  pickPdf: () => Promise<PdfFileInfo | null>
  pickOutputDir: () => Promise<string | null>
  inspect: (targetPath: string) => Promise<PdfInspectResponse>
  run: (inputPath: string, outputDir: string) => Promise<PdfRunResponse>
  preview: (targetPath: string) => Promise<void>
  print: (targetPath: string) => Promise<void>
  showInFolder: (targetPath: string) => Promise<void>
  openPath: (targetPath: string) => Promise<void>
}
