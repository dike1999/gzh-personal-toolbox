import { contextBridge, ipcRenderer } from 'electron'
import type {
  CiphertextApi,
  CompareApi,
  DocRenameApi,
  EmailDraftApi,
  PdfApi,
  PdfBatchProgress,
  RenamePair,
  WatermarkOptions,
  SpArchiveApi,
  SettingsApi,
} from '../src/shared/types'

const ciphertextApi: CiphertextApi = {
  pickFiles: () => ipcRenderer.invoke('ciphertext:pick-files'),
  pickFolder: () => ipcRenderer.invoke('ciphertext:pick-folder'),
  listPdfs: (folderPath) => ipcRenderer.invoke('ciphertext:list-pdfs', folderPath),
  readFile: (filePath) => ipcRenderer.invoke('ciphertext:read-file', filePath),
  readOcrAsset: (name) => ipcRenderer.invoke('pdf:read-ocr-asset', name),
  assemble: (sourcePath, pages, outputSuffix) =>
    ipcRenderer.invoke('ciphertext:assemble', sourcePath, pages, outputSuffix),
  showInFolder: (targetPath) => ipcRenderer.invoke('ciphertext:show-in-folder', targetPath),
}

contextBridge.exposeInMainWorld('ciphertextApi', ciphertextApi)

const compareApi: CompareApi = {
  exportExcel: (payload) => ipcRenderer.invoke('compare:export-excel', payload),
  showExported: (filePath) => ipcRenderer.invoke('compare:show-exported', filePath),
  saveRun: (run) => ipcRenderer.invoke('compare:save-run', run),
  restoreRun: (id) => ipcRenderer.invoke('compare:restore-run', id),
  clearRuns: () => ipcRenderer.invoke('compare:clear-runs'),
}

contextBridge.exposeInMainWorld('compareApi', compareApi)

const pdfApi: PdfApi = {
  pauseBatch: (kind, paused) => ipcRenderer.invoke('pdf:pause', kind, paused),
  recovery: kind => ipcRenderer.invoke('pdf:recovery', kind),
  resume: kind => ipcRenderer.invoke('pdf:resume', kind),
  discardRecovery: kind => ipcRenderer.invoke('pdf:discard', kind),
  cancelBatch: (kind) => ipcRenderer.invoke('pdf:cancel-batch', kind),
  pickFiles: () => ipcRenderer.invoke('pdf:pick-files'),
  pickFolder: () => ipcRenderer.invoke('pdf:pick-folder'),
  pickOutputDir: () => ipcRenderer.invoke('pdf:pick-output-dir'),
  inspect: (targetPath) => ipcRenderer.invoke('pdf:inspect', targetPath),
  runBatch: (inputPaths, options) =>
    ipcRenderer.invoke('pdf:run-batch', inputPaths, options),
  onBatchProgress: (handler) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: PdfBatchProgress) =>
      handler(progress)
    ipcRenderer.on('pdf:batch-progress', listener)
    return () => ipcRenderer.removeListener('pdf:batch-progress', listener)
  },
  rename: (pairs: RenamePair[]) => ipcRenderer.invoke('app:rename', pairs),
  previewRename: (pairs) => ipcRenderer.invoke('app:preview-rename', pairs),
  runWatermark: (inputPaths: string[], options: WatermarkOptions) =>
    ipcRenderer.invoke('watermark:run', inputPaths, options),
  onWatermarkProgress: (handler) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: PdfBatchProgress) =>
      handler(progress)
    ipcRenderer.on('watermark:progress', listener)
    return () => ipcRenderer.removeListener('watermark:progress', listener)
  },
  readPdf: (targetPath: string) => ipcRenderer.invoke('pdf:read', targetPath),
  readOcrAsset: (name) => ipcRenderer.invoke('pdf:read-ocr-asset', name),
  preview: (targetPath) => ipcRenderer.invoke('pdf:preview', targetPath),
  print: (targetPath) => ipcRenderer.invoke('pdf:print', targetPath),
  showInFolder: (targetPath) => ipcRenderer.invoke('app:show-in-folder', targetPath),
  openPath: (targetPath) => ipcRenderer.invoke('app:open-path', targetPath),
}

contextBridge.exposeInMainWorld('pdfApi', pdfApi)

const docRenameApi: DocRenameApi = {
  pickFiles: () => ipcRenderer.invoke('doc-rename:pick-files'),
  pickFolder: () => ipcRenderer.invoke('doc-rename:pick-folder'),
  readFile: (targetPath) => ipcRenderer.invoke('doc-rename:read-file', targetPath),
  rename: (targets) => ipcRenderer.invoke('doc-rename:rename', targets),
  renameFolders: (folderPaths) =>
    ipcRenderer.invoke('doc-rename:rename-folders', folderPaths),
  exportReport: (folderPath, rows) =>
    ipcRenderer.invoke('doc-rename:export-report', folderPath, rows),
  fetchPage: (url, targetText) =>
    ipcRenderer.invoke('doc-rename:fetch-page', url, targetText),
  abortFetch: () => ipcRenderer.invoke('doc-rename:abort-fetch'),
  showInFolder: (targetPath) =>
    ipcRenderer.invoke('doc-rename:show-in-folder', targetPath),
}

contextBridge.exposeInMainWorld('docRenameApi', docRenameApi)

const spArchiveApi: SpArchiveApi = {
  pickConfig: () => ipcRenderer.invoke('local-tools:pick-config'),
  loadConfig: (configPath) => ipcRenderer.invoke('local-tools:load-config', configPath),
  pickExcel: () => ipcRenderer.invoke('local-tools:pick-excel'),
  findTodaySummary: (folderPath) => ipcRenderer.invoke('sp-archive:find-summary', folderPath),
  pickFolder: () => ipcRenderer.invoke('local-tools:pick-folder'),
  preview: (excelPath) => ipcRenderer.invoke('sp-archive:preview', excelPath),
  run: (options) => ipcRenderer.invoke('sp-archive:run', options),
  showInFolder: (targetPath) => ipcRenderer.invoke('local-tools:show-in-folder', targetPath),
  onLog: (handler) => {
    const listener = (_event: Electron.IpcRendererEvent, line: string) => handler(line)
    ipcRenderer.on('sp-archive:log', listener)
    return () => ipcRenderer.removeListener('sp-archive:log', listener)
  },
  onStage: (handler) => {
    const listener = (_event: Electron.IpcRendererEvent, stage: string) => handler(stage)
    ipcRenderer.on('sp-archive:stage', listener)
    return () => ipcRenderer.removeListener('sp-archive:stage', listener)
  },
}

const emailDraftApi: EmailDraftApi = {
  pickConfig: () => ipcRenderer.invoke('local-tools:pick-config'),
  loadConfig: (configPath) => ipcRenderer.invoke('local-tools:load-config', configPath),
  pickExcel: () => ipcRenderer.invoke('local-tools:pick-excel'),
  pickFolder: () => ipcRenderer.invoke('local-tools:pick-folder'),
  run: (options) => ipcRenderer.invoke('email-draft:run', options),
  showInFolder: (targetPath) => ipcRenderer.invoke('local-tools:show-in-folder', targetPath),
  onLog: (handler) => {
    const listener = (_event: Electron.IpcRendererEvent, line: string) => handler(line)
    ipcRenderer.on('email-draft:log', listener)
    return () => ipcRenderer.removeListener('email-draft:log', listener)
  },
  onStage: (handler) => {
    const listener = (_event: Electron.IpcRendererEvent, stage: string) => handler(stage)
    ipcRenderer.on('email-draft:stage', listener)
    return () => ipcRenderer.removeListener('email-draft:stage', listener)
  },
}

contextBridge.exposeInMainWorld('spArchiveApi', spArchiveApi)
contextBridge.exposeInMainWorld('emailDraftApi', emailDraftApi)

const settingsApi: SettingsApi = {
  get: () => ipcRenderer.invoke('settings:get'),
  save: (settings) => ipcRenderer.invoke('settings:save', settings),
  pickJson: () => ipcRenderer.invoke('settings:pick-json'),
  importFile: (kind, filePath) => ipcRenderer.invoke('settings:import', kind, filePath),
  exportFile: () => ipcRenderer.invoke('settings:export'),
}

contextBridge.exposeInMainWorld('settingsApi', settingsApi)

// Capture native file paths in the isolated preload, never trust arbitrary renderer paths.
let dropped: string[] = []
window.addEventListener('drop', event => {
  if (!event.isTrusted) return
  dropped = Array.from(event.dataTransfer?.files ?? [], file => (file as File & { path: string }).path)
  window.setTimeout(() => { dropped = [] }, 0)
}, true)

const workspaceApi: import('../src/shared/types').WorkspaceApi = {
  getHistory: (key) => ipcRenderer.invoke('workspace:history', key),
  setHistory: (key, content) => ipcRenderer.invoke('workspace:save-history', key, content),
  readDrop: (paths, documents) => {
    if (!dropped.length || !Array.isArray(paths) || paths.length !== dropped.length ||
      paths.some((item, index) => item !== dropped[index])) return Promise.resolve([])
    const files = dropped
    dropped = []
    return ipcRenderer.invoke('workspace:drop', files, documents === true)
  },
  cancelLocal: (kind) => ipcRenderer.invoke('local-tools:cancel', kind),
  setTaskFeedback: (state) => ipcRenderer.invoke('workspace:task-feedback', state),
  notifyTaskComplete: (feedback) => ipcRenderer.invoke('workspace:task-complete', feedback),
}
contextBridge.exposeInMainWorld('workspaceApi', workspaceApi)
