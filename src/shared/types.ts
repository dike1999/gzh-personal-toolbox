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

export type PdfKind = 'print' | 'watermark'

export interface PdfRecovery {
  pending: number
  skipped: number
  total: number
  outputMode: PdfOutputMode
  suffix: string
  outputDir: string
}

export interface PdfBatchItem {
  signed?: boolean
  verifiedPages?: number
  backupPath?: string
  cancelled?: boolean
  inputPath: string
  inputName: string
  ok: boolean
  outputPath?: string
  result?: PdfRunResult
  code?: PdfErrorCode
  message?: string
}

export interface PdfBatchResult {
  cancelled?: number
  total: number
  succeeded: number
  failed: number
  items: PdfBatchItem[]
  durationMs: number
}

export interface PdfBatchProgress {
  phase?: 'inspect' | 'write'
  etaSeconds?: number
  concurrency?: number
  paused?: boolean
  done: number
  total: number
  currentName: string
}

export interface RenamePair {
  from: string
  to: string
  stamp?: string
  folder?: boolean
}

export interface RenameItemResult {
  from: string
  to: string
  stamp?: string
  folder?: boolean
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
  verifiedPages?: number
  backupPath?: string
  cancelled?: boolean
  signed?: boolean
  inputPath: string
  inputName: string
  ok: boolean
  outputPath?: string
  pages?: number
  message?: string
}

export interface WatermarkResult {
  cancelled?: number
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
  pauseBatch: (kind: PdfKind, paused: boolean) => Promise<void>
  recovery: (kind: PdfKind) => Promise<PdfRecovery | null>
  resume: (kind: PdfKind) => Promise<PdfBatchResponse>
  discardRecovery: (kind: PdfKind) => Promise<void>
  cancelBatch: (kind: 'print' | 'watermark') => Promise<void>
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
  previewRename: (pairs: RenamePair[]) => Promise<RenameResponse>
  runWatermark: (
    inputPaths: string[],
    options: WatermarkOptions,
  ) => Promise<WatermarkResponse>
  onWatermarkProgress: (
    handler: (progress: PdfBatchProgress) => void,
  ) => () => void
  readPdf: (targetPath: string) => Promise<Uint8Array | null>
  readOcrAsset: (name: 'det' | 'rec') => Promise<Uint8Array>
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
  stamp?: string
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
  pickFiles: () => Promise<DocRenamePickResult>
  pickFolder: () => Promise<DocRenamePickResult>
  readFile: (targetPath: string) => Promise<Uint8Array | null>
  rename: (targets: Array<{ from: string; toName: string }>) => Promise<DocRenameRenameResult>
  renameFolders: (folderPaths: string[]) => Promise<RenameItemResult[]>
  exportReport: (
    folderPath: string,
    rows: DocRenameResult[],
  ) => Promise<DocRenameReportResponse>
  fetchPage: (url: string, targetText: string) => Promise<DocRenamePageCheck>
  abortFetch: () => Promise<void>
  showInFolder: (targetPath: string) => Promise<void>
}

export interface TaskFeedbackState {
  running: boolean
  progress: number | null
}

export interface TaskCompleteFeedback {
  title: string
  body?: string
}

export interface WorkspaceApi {
  getHistory: (key: string) => Promise<string>
  setHistory: (key: string, content: string) => Promise<void>
  readDrop: (paths: string[], documents: boolean) => Promise<PdfFileInfo[]>
  cancelLocal: (kind: 'sp-archive' | 'email-draft') => Promise<void>
  setTaskFeedback: (state: TaskFeedbackState) => Promise<void>
  notifyTaskComplete: (feedback: TaskCompleteFeedback) => Promise<void>
}

export interface LocalPathPickResult {
  canceled: boolean
  path: string
}

export interface SpArchiveRow {
  row: number
  project: string
  path: string
  type: string
  dest: string
}

export interface SpArchivePreview {
  sheetName: string
  headers: string[]
  rows: SpArchiveRow[]
}

export interface SpArchiveOptions {
  retryFailed?: boolean
  configPath?: string
  excelPath: string
  archiveBase: string
  companyFolder: string
  writeBack: boolean
  enableArchive?: boolean
  enableUpload?: boolean
}

export interface SpArchiveItemResult {
  row: number
  project: string
  fileType: string
  sourcePath: string
  dest: string
  status: string
  uploadStatus: string
}

export interface SpArchiveStats {
  archived: number
  skipped: number
  failed: number
  noArchive: number
  uploadPlanned: number
  uploadSkipped: number
  uploadPending: number
}

export interface SpArchiveRunResult {
  items: SpArchiveItemResult[]
  stats: SpArchiveStats
  outputExcelPath: string
  uploadPlan: Array<{ project: string; rows: number[]; files: string[] }>
}

export interface SpArchiveApi {
  pickConfig: () => Promise<LocalPathPickResult>
  loadConfig: (configPath: string) => Promise<ToolConfigResult>
  pickExcel: () => Promise<LocalPathPickResult>
  findTodaySummary: (folderPath: string) => Promise<LocalPathPickResult>
  pickFolder: () => Promise<LocalPathPickResult>
  preview: (excelPath: string) => Promise<SpArchivePreview>
  run: (options: SpArchiveOptions) => Promise<SpArchiveRunResult>
  showInFolder: (targetPath: string) => Promise<void>
  onLog: (handler: (line: string) => void) => () => void
  onStage: (handler: (stage: string) => void) => () => void
}

export interface EmailDraftOptions {
  retryFailed?: boolean
  configPath?: string
  trackingPath: string
  lookupPath: string
  todayFolder: string
  outputDir: string
  recursive: boolean
  signatureName?: string
  downloadTracking?: boolean
  createOutlookDrafts?: boolean
  exportEmlBackup?: boolean
}

export interface EmailDraftRecord {
  recordNo: number
  fileName: string
  fullPath: string
  modifiedAt: string
  extension: string
  fileType: string
  role: string
  matchKey: string
  matchMode: string
  matched: string
  trackingRow: string
  projectNo: string
  ou: string
  ra: string
  raMail: string
  ro: string
  roMail: string
  ram: string
  ramMail: string
  draftStatus: string
  draftSubject: string
  to: string
  cc: string
  body: string
  attachmentCount: string
  dateCheck: string
  dateType: string
  fileDate: string
  trackingDate: string
}

export interface EmailDraftJob {
  type: string
  subject: string
  to: string
  cc: string
  body: string
  status: string
  attachments: string[]
  emlPath?: string
}

export interface EmailDraftRunResult {
  records: EmailDraftRecord[]
  jobs: EmailDraftJob[]
  outputExcelPath: string
  emlFiles: string[]
  warnings: string[]
  stats: { records: number; jobs: number; created: number; skipped: number }
}

export interface EmailDraftApi {
  pickConfig: () => Promise<LocalPathPickResult>
  loadConfig: (configPath: string) => Promise<ToolConfigResult>
  pickExcel: () => Promise<LocalPathPickResult>
  pickFolder: () => Promise<LocalPathPickResult>
  run: (options: EmailDraftOptions) => Promise<EmailDraftRunResult>
  showInFolder: (targetPath: string) => Promise<void>
  onLog: (handler: (line: string) => void) => () => void
  onStage: (handler: (stage: string) => void) => () => void
}

export interface ToolUserProfile {
  username: string
  submissionTrackerPath: string
  approvalTrackerPath: string
  peopleMappingPath: string
  todayFileFolder: string
  chromeDownloadDir: string
  archiveBasePrefix: string
  archiveCompanyFolder: string
  signatureName: string
  signatureHtml: string
  emailTemplates: Record<string, string>
  chromeExecutable: string
  chromeUserDataFolder: string
}

export interface ToolConfigResult {
  configPath: string
  username: string
  profile: ToolUserProfile
  raProcessProjectUrl: string
  raProcessTrackingUrl: string
}

export interface RaProcessColumns {
  project: string
  path: string
  type: string
  upload: string
  dest: string
  archive: string
  exec: string
  tracking: {
    ou: number
    ra: number
    accept: number
    reviewDate: number
    preReview: number
    correctionPairs: Array<[number, number]>
    correctionNames?: string[]
    acceptDateKeywords?: string[]
    projectNoKeywords?: string[]
  }
  lookup: {
    ouSheet: string
    ouKey: string
    ouValues: string[]
    raSheet: string
    raKey: string
    raValues: string[]
  }
}

export interface RaClassificationRule {
  type: string
  role: 'receipt' | 'payment' | 'correction' | 'review' | 'preReview'
  keywords: string[]
  keyMode: 'firstN' | 'preReview'
  keyLength?: number
}

export interface RaProcessSettings {
  projectUrl: string
  trackingUrl: string
  archiveFolderMap: Record<string, string>
  fiscalYearSuffix: string
  columns: RaProcessColumns
  classification: RaClassificationRule[]
  summaryHeaders: string[]
  trackingFileName: string
  subjectPattern?: string
  subjectCombinedPattern?: string
  paymentSuffix?: string
  matchModeLabels?: { acceptance?: string; correction?: string }
  dateLabels?: {
    receipt?: string
    review?: string
    preReview?: string
    correctionFallback?: string
  }
  summaryFilePattern: string
  outputFilePattern: string
}

export interface AppSensitiveSettings {
  username?: string
  legacyConfig?: LegacyConfigShape
  raProcess?: RaProcessSettings
}

export interface LegacyUserProfileConfig {
  submission_tracker_path?: string
  approval_tracker_path?: string
  people_mapping_path?: string
  today_file_folder?: string
  chrome_download_dir?: string
  archive_base_prefix?: string
  archive_company_folder?: string
  signature_name?: string
  signature_html_default?: string
  email_templates?: Record<string, string>
  [key: string]: unknown
}

export interface LegacyConfigShape {
  site?: Record<string, unknown>
  keywords?: string[]
  user_profiles?: Record<string, LegacyUserProfileConfig>
  [key: string]: unknown
}

export interface SensitiveSettingsResult {
  storagePath: string
  settings: AppSensitiveSettings
  profiles: string[]
}

export interface SettingsApi {
  get: () => Promise<SensitiveSettingsResult>
  save: (settings: AppSensitiveSettings) => Promise<SensitiveSettingsResult>
  pickJson: () => Promise<LocalPathPickResult>
  importFile: (
    kind: 'legacy' | 'raProcess' | 'all',
    filePath: string,
  ) => Promise<SensitiveSettingsResult | null>
  exportFile: () => Promise<LocalPathPickResult>
}

export interface CiphertextPageResult {
  page: number
  kind: 'text' | 'scanned' | 'skipped'
  homepage: boolean
  standardColumn: boolean
  resultNumbers: number
  modified: boolean
  note: string
  reviewItems?: Array<'标准要求' | '检验结果'>
}

export interface CiphertextAssemblePage {
  index: number
  jpeg: Uint8Array
  width: number
  height: number
}

export interface CiphertextAssembleResult {
  outputPath: string
  pageCount: number
}

export interface CiphertextPreviewPage {
  page: number
  dataUrl: string
  width: number
  height: number
}

export interface CiphertextPreview {
  filePath: string
  pages: CiphertextPreviewPage[]
}

export interface CiphertextApi {
  pickFiles: () => Promise<LocalPathPickResult[]>
  pickFolder: () => Promise<LocalPathPickResult>
  listPdfs: (folderPath: string) => Promise<string[]>
  readFile: (filePath: string) => Promise<Uint8Array>
  readOcrAsset: (name: 'det' | 'rec') => Promise<Uint8Array>
  assemble: (
    sourcePath: string,
    pages: CiphertextAssemblePage[],
    outputSuffix: string,
  ) => Promise<CiphertextAssembleResult>
  showInFolder: (targetPath: string) => Promise<void>
}

export interface CompareIdentityFields {
  date: string
  verifyCode: string
  certNo: string
  productName: string
}

export interface CompareExportFileInfo {
  name: string
  folder: string
  pageCount: number
}

export interface CompareExportSpan {
  kind: string
  text: string
}

export interface CompareExportDiff {
  page: number
  location: string
  type: string
  aText: string
  bText: string
  aSpans: CompareExportSpan[]
  bSpans: CompareExportSpan[]
  reason: string
  hasOcr: boolean
  reviewed: boolean
  lowConfidence: boolean
  matchUncertain: boolean
}

export interface CompareExportCombo {
  seq: number
  versionLabel: string
  comparedAt: string
  files: { a: CompareExportFileInfo; b: CompareExportFileInfo }
  identity: CompareIdentityFields
  identityFile: 'a' | 'b'
  diffs: CompareExportDiff[]
}

export interface CompareExportPayload {
  exportedAt: string
  combos: CompareExportCombo[]
}

export interface CompareExportResponse {
  ok: boolean
  canceled?: boolean
  path?: string
  message?: string
}

export interface CompareRunFileStamp {
  path: string
  name: string
  size: number
  pageCount: number
  folderHint?: string
  sha256?: string
}

export interface CompareRunReview {
  reviewedIds: string[]
  roleOverrides: Array<[string, boolean]>
  suppressFixedSymbolDiffs: boolean
}

export interface CompareRunRecord {
  id: string
  at: number
  files: { a: CompareRunFileStamp; b: CompareRunFileStamp }
  result: unknown
  review: CompareRunReview
}

export interface CompareRunSaveResult {
  ok: boolean
  message?: string
}

export interface CompareRunRestoreResult {
  ok: boolean
  message?: string
  run?: CompareRunRecord
  bytesA?: Uint8Array
  bytesB?: Uint8Array
  missing?: Array<'A' | 'B'>
}

export interface CompareApi {
  exportExcel: (payload: CompareExportPayload) => Promise<CompareExportResponse>
  showExported: (filePath: string) => Promise<void>
  saveRun: (run: CompareRunRecord) => Promise<CompareRunSaveResult>
  restoreRun: (id: string) => Promise<CompareRunRestoreResult>
  clearRuns: () => Promise<void>
}
