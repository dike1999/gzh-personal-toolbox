import { app, BrowserWindow, dialog, ipcMain, protocol, shell } from 'electron'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { PdfProcessError, inspectPdf, processPdf } from './pdf/processor'
import type {
  PdfFileInfo,
  PdfInspectResponse,
  PdfRunResponse,
} from '../src/shared/types'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'pdfview',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
])

const __dirname = path.dirname(fileURLToPath(import.meta.url))

process.env.APP_ROOT = path.join(__dirname, '..')

export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL']
export const MAIN_DIST = path.join(process.env.APP_ROOT, 'dist-electron')
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist')

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL
  ? path.join(process.env.APP_ROOT, 'public')
  : RENDERER_DIST

let win: BrowserWindow | null = null

function createWindow() {
  win = new BrowserWindow({
    title: 'PDF 水印清理 · 单文件 Demo',
    width: 1180,
    height: 820,
    minWidth: 900,
    minHeight: 640,
    backgroundColor: '#e8eaed',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      plugins: true,
    },
  })

  win.on('closed', () => {
    win = null
  })

  if (VITE_DEV_SERVER_URL) {
    win.loadURL(VITE_DEV_SERVER_URL)
  } else {
    win.loadFile(path.join(RENDERER_DIST, 'index.html'))
  }
}

function parentWindow(sender: Electron.WebContents): BrowserWindow | undefined {
  return BrowserWindow.fromWebContents(sender) ?? undefined
}

ipcMain.handle('pdf:pick-file', async (event): Promise<PdfFileInfo | null> => {
  const dialogOptions: Electron.OpenDialogOptions = {
    title: '选择要处理的 PDF',
    properties: ['openFile'],
    filters: [{ name: 'PDF 文件', extensions: ['pdf'] }],
  }
  const parent = parentWindow(event.sender)
  const result = parent
    ? await dialog.showOpenDialog(parent, dialogOptions)
    : await dialog.showOpenDialog(dialogOptions)

  const filePath = result.filePaths[0]
  if (result.canceled || !filePath) return null

  const stat = await fs.stat(filePath)
  return { path: filePath, name: path.basename(filePath), size: stat.size }
})

ipcMain.handle('pdf:pick-output-dir', async (event): Promise<string | null> => {
  const dialogOptions: Electron.OpenDialogOptions = {
    title: '选择输出目录',
    properties: ['openDirectory', 'createDirectory'],
  }
  const parent = parentWindow(event.sender)
  const result = parent
    ? await dialog.showOpenDialog(parent, dialogOptions)
    : await dialog.showOpenDialog(dialogOptions)

  if (result.canceled || !result.filePaths[0]) return null
  return result.filePaths[0]
})

ipcMain.handle(
  'pdf:run',
  async (_event, inputPath: unknown, outputDir: unknown): Promise<PdfRunResponse> => {
    if (typeof inputPath !== 'string' || typeof outputDir !== 'string') {
      return { ok: false, code: 'invalid', message: '参数不合法' }
    }

    try {
      const result = await processPdf(inputPath, outputDir)
      return { ok: true, result }
    } catch (error) {
      if (error instanceof PdfProcessError) {
        return { ok: false, code: error.code, message: error.message }
      }
      return { ok: false, code: 'unknown', message: (error as Error).message }
    }
  },
)

ipcMain.handle(
  'pdf:inspect',
  async (_event, targetPath: unknown): Promise<PdfInspectResponse> => {
    if (typeof targetPath !== 'string' || !targetPath) {
      return { ok: false, code: 'invalid', message: '参数不合法' }
    }

    try {
      const result = await inspectPdf(targetPath)
      return { ok: true, result }
    } catch (error) {
      if (error instanceof PdfProcessError) {
        return { ok: false, code: error.code, message: error.message }
      }
      return { ok: false, code: 'unknown', message: (error as Error).message }
    }
  },
)

ipcMain.handle('app:show-in-folder', async (_event, targetPath: unknown) => {
  if (typeof targetPath === 'string' && targetPath) {
    shell.showItemInFolder(targetPath)
  }
})

function openPdfPreview(targetPath: string): BrowserWindow {
  const preview = new BrowserWindow({
    title: `预览 · ${path.basename(targetPath)}`,
    width: 1000,
    height: 800,
    backgroundColor: '#525659',
    autoHideMenuBar: true,
    webPreferences: {
      plugins: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  void preview.loadURL(pathToFileURL(targetPath).toString())
  return preview
}

ipcMain.handle('pdf:preview', async (_event, targetPath: unknown) => {
  if (typeof targetPath !== 'string' || !targetPath) return
  openPdfPreview(targetPath)
})

ipcMain.handle('pdf:print', async (_event, targetPath: unknown) => {
  if (typeof targetPath !== 'string' || !targetPath) return

  const preview = openPdfPreview(targetPath)
  preview.webContents.once('did-finish-load', () => {
    setTimeout(() => {
      preview.webContents.print(
        { silent: false, printBackground: true },
        (success, reason) => {
          if (!success) console.warn('[pdf:print]', reason)
        },
      )
    }, 1200)
  })
})

ipcMain.handle('app:open-path', async (_event, targetPath: unknown) => {
  if (typeof targetPath === 'string' && targetPath) {
    const message = await shell.openPath(targetPath)
    if (message) console.error('[open-path]', message)
  }
})

const hasLock = app.requestSingleInstanceLock()

if (!hasLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })

  app.whenReady().then(() => {
    protocol.registerFileProtocol('pdfview', (request, callback) => {
      try {
        const url = new URL(request.url)
        const targetPath = url.searchParams.get('path')
        if (!targetPath) {
          callback({ error: -6 })
          return
        }
        callback({ path: targetPath })
      } catch {
        callback({ error: -2 })
      }
    })

    createWindow()
  })
}
