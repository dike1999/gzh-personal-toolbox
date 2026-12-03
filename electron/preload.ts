import { contextBridge, ipcRenderer } from 'electron'
import type { PdfApi } from '../src/shared/types'

const pdfApi: PdfApi = {
  pickPdf: () => ipcRenderer.invoke('pdf:pick-file'),
  pickOutputDir: () => ipcRenderer.invoke('pdf:pick-output-dir'),
  inspect: (targetPath) => ipcRenderer.invoke('pdf:inspect', targetPath),
  run: (inputPath, outputDir) => ipcRenderer.invoke('pdf:run', inputPath, outputDir),
  preview: (targetPath) => ipcRenderer.invoke('pdf:preview', targetPath),
  print: (targetPath) => ipcRenderer.invoke('pdf:print', targetPath),
  showInFolder: (targetPath) => ipcRenderer.invoke('app:show-in-folder', targetPath),
  openPath: (targetPath) => ipcRenderer.invoke('app:open-path', targetPath),
}

contextBridge.exposeInMainWorld('pdfApi', pdfApi)
