import { contextBridge, ipcRenderer } from 'electron'
import type {
  DocRenameApi,
  PdfApi,
  PdfBatchProgress,
  RenamePair,
  WatermarkOptions,
} from '../src/shared/types'

const pdfApi: PdfApi = {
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
  runWatermark: (inputPaths: string[], options: WatermarkOptions) =>
    ipcRenderer.invoke('watermark:run', inputPaths, options),
  onWatermarkProgress: (handler) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: PdfBatchProgress) =>
      handler(progress)
    ipcRenderer.on('watermark:progress', listener)
    return () => ipcRenderer.removeListener('watermark:progress', listener)
  },
  readPdf: (targetPath: string) => ipcRenderer.invoke('pdf:read', targetPath),
  preview: (targetPath) => ipcRenderer.invoke('pdf:preview', targetPath),
  print: (targetPath) => ipcRenderer.invoke('pdf:print', targetPath),
  showInFolder: (targetPath) => ipcRenderer.invoke('app:show-in-folder', targetPath),
  openPath: (targetPath) => ipcRenderer.invoke('app:open-path', targetPath),
}

contextBridge.exposeInMainWorld('pdfApi', pdfApi)

const docRenameApi: DocRenameApi = {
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
