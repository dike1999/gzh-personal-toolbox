import { contextBridge, ipcRenderer } from 'electron'
import type { PdfApi } from '../src/shared/types'

const pdfApi: PdfApi = {
  pickFiles: () => ipcRenderer.invoke('pdf:pick-files'),
  pickFolder: () => ipcRenderer.invoke('pdf:pick-folder'),
  pickOutputDir: () => ipcRenderer.invoke('pdf:pick-output-dir'),
  inspect: (targetPath) => ipcRenderer.invoke('pdf:inspect', targetPath),
  runBatch: (inputPaths, options) =>
    ipcRenderer.invoke('pdf:run-batch', inputPaths, options),
  preview: (targetPath) => ipcRenderer.invoke('pdf:preview', targetPath),
  print: (targetPath) => ipcRenderer.invoke('pdf:print', targetPath),
  showInFolder: (targetPath) => ipcRenderer.invoke('app:show-in-folder', targetPath),
  openPath: (targetPath) => ipcRenderer.invoke('app:open-path', targetPath),
}

contextBridge.exposeInMainWorld('pdfApi', pdfApi)
