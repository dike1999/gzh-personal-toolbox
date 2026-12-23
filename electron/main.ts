import { app, BrowserWindow, dialog, protocol, shell } from 'electron'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { PdfProcessError } from './pdf/processor'
import type {
  PdfFileInfo,
  PdfFolderPickResult,
  PdfInspectResponse,
} from '../src/shared/types'
import { registerPdfJobs } from './pdf/jobs'
import { executeInWorker } from './pdf/pool'
import { handle, allowedFile, grantFile, grantFolder, trustWindow } from './access'
import { registerDocRenameIpc } from './docRename'
import { renameBatch } from './rename/service'
import { registerLocalToolsIpc } from './localTools'
import { registerWorkspace } from './workspace'
import { registerAppConfigIpc } from './appConfig'
import { registerCiphertextIpc } from './ciphertext'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'pdfview',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
])

registerPdfJobs()
registerDocRenameIpc()
registerLocalToolsIpc()
registerAppConfigIpc()
registerCiphertextIpc()

const __dirname = path.dirname(fileURLToPath(import.meta.url))

process.env.APP_ROOT = path.join(__dirname, '..')

export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL']
export const MAIN_DIST = path.join(process.env.APP_ROOT, 'dist-electron')
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist')

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL
  ? path.join(process.env.APP_ROOT, 'public')
  : RENDERER_DIST

let win: BrowserWindow | null = null
registerWorkspace(() => win)

function createWindow() {
  win = new BrowserWindow({
    title: 'GZH · 个人工具箱',
    icon: path.join(process.env.APP_ROOT, 'build', 'icon.png'),
    width: 1180,
    height: 820,
    minWidth: 900,
    minHeight: 640,
    show: false,
    backgroundColor: '#f6f7f9',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      plugins: true,
    },
  })

  trustWindow(win.webContents)
  win.webContents.on('will-prevent-unload', event => {
    if (!win) return
    const response = dialog.showMessageBoxSync(win, {
      type: 'warning',
      message: '仍有任务正在执行',
      detail: '关闭窗口会中断处理，已完成的操作将保留。',
      buttons: ['继续处理', '关闭窗口'],
      defaultId: 0,
      cancelId: 0,
    })
    if (response === 1) event.preventDefault()
  })
  win.on('closed', () => {
    win = null
  })

  win.once('ready-to-show', () => {
    win?.show()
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

async function toFileInfo(filePath: string, root?: string): Promise<PdfFileInfo> {
  await grantFile(filePath)
  const stat = await fs.stat(filePath)
  const info: PdfFileInfo = {
    path: filePath,
    name: path.basename(filePath),
    size: stat.size,
  }
  if (root) info.relativePath = path.relative(root, filePath)
  return info
}

async function collectPdfFiles(root: string): Promise<PdfFileInfo[]> {
  const found: string[] = []

  async function walk(dir: string): Promise<void> {
    let entries: import('node:fs').Dirent[]
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      if (found.length >= 5000) throw new Error('一次最多导入 5000 份 PDF')
      if (entry.name.startsWith('.')) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(full)
      } else if (entry.isFile() && /\.pdf$/i.test(entry.name)) {
        found.push(full)
      }
    }
  }

  await walk(root)
  found.sort((a, b) => a.localeCompare(b, 'zh-CN'))
  return Promise.all(found.map((filePath) => toFileInfo(filePath, root)))
}

handle('pdf:pick-files', async (event): Promise<PdfFileInfo[]> => {
  const dialogOptions: Electron.OpenDialogOptions = {
    title: '选择要处理的 PDF（可多选）',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'PDF 文件', extensions: ['pdf'] }],
  }
  const parent = parentWindow(event.sender)
  const result = parent
    ? await dialog.showOpenDialog(parent, dialogOptions)
    : await dialog.showOpenDialog(dialogOptions)

  if (result.canceled || result.filePaths.length === 0) return []
  return Promise.all(result.filePaths.map((filePath) => toFileInfo(filePath)))
})

handle('pdf:pick-folder', async (event): Promise<PdfFolderPickResult> => {
  const dialogOptions: Electron.OpenDialogOptions = {
    title: '选择包含 PDF 的文件夹（含子文件夹）',
    properties: ['openDirectory'],
  }
  const parent = parentWindow(event.sender)
  const result = parent
    ? await dialog.showOpenDialog(parent, dialogOptions)
    : await dialog.showOpenDialog(dialogOptions)

  const folderPath = result.filePaths[0]
  if (result.canceled || !folderPath) {
    return { canceled: true, folderPath: '', files: [] }
  }

  await grantFolder(folderPath)
  return { canceled: false, folderPath, files: await collectPdfFiles(folderPath) }
})

handle('pdf:pick-output-dir', async (event): Promise<string | null> => {
  const dialogOptions: Electron.OpenDialogOptions = {
    title: '选择另存为新文件的目录',
    properties: ['openDirectory', 'createDirectory'],
  }
  const parent = parentWindow(event.sender)
  const result = parent
    ? await dialog.showOpenDialog(parent, dialogOptions)
    : await dialog.showOpenDialog(dialogOptions)

  return result.canceled || !result.filePaths[0] ? null : grantFolder(result.filePaths[0])
})

handle(
  'pdf:inspect',
  async (_event, targetPath: unknown): Promise<PdfInspectResponse> => {
    if (typeof targetPath !== 'string' || !await allowedFile(targetPath)) {
      return { ok: false, code: 'invalid', message: '参数不合法' }
    }

    try {
      const result = await executeInWorker({ type: 'inspect', input: targetPath }, new AbortController().signal)
      return { ok: true, result }
    } catch (error) {
      if (error instanceof PdfProcessError) {
        return { ok: false, code: error.code, message: error.message }
      }
      return { ok: false, code: 'unknown', message: (error as Error).message }
    }
  },
)

handle('app:show-in-folder', async (_event, targetPath: unknown) => {
  if (typeof targetPath === 'string' && targetPath) {
    shell.showItemInFolder(targetPath)
  }
})

async function renameSelected(pairs: unknown, preview = false) {
  if (!Array.isArray(pairs) || !pairs.length || pairs.length > 10000) return renameBatch([], preview)
  for (const pair of pairs) {
    // Undo records have a version stamp verified by moveDocument, including after restart.
    if (!pair || (!(typeof pair.stamp === 'string' && pair.stamp && !preview) && !await allowedFile(pair.from, true))) {
      return { ok: false, code: 'invalid', message: '请先选择要重命名的文件' }
    }
  }
  const response = await renameBatch(pairs, preview)
  if (response.ok && !preview) {
    for (const item of response.result.items) {
      if (item.ok && !item.folder) await grantFile(item.to).catch(() => undefined)
    }
  }
  return response
}
handle('app:preview-rename', (_, pairs: unknown) => renameSelected(pairs, true))
handle('app:rename', (_, pairs: unknown) => renameSelected(pairs))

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

handle('pdf:preview', async (_event, targetPath: unknown) => {
  if (typeof targetPath !== 'string' || !await allowedFile(targetPath)) return
  openPdfPreview(targetPath)
})

handle('pdf:read', async (_event, targetPath: unknown) => {
  if (typeof targetPath !== 'string' || !await allowedFile(targetPath)) return null
  try {
    const buffer = await fs.readFile(targetPath)
    return new Uint8Array(buffer)
  } catch {
    return null
  }
})

handle('pdf:read-ocr-asset', async (_event, name: unknown) => {
  const files = {
    det: 'ch_PP-OCRv4_det_infer.onnx',
    rec: 'ch_PP-OCRv4_rec_infer.onnx',
    dict: 'ppocr_keys_v1.txt',
  } as const
  if (name !== 'det' && name !== 'rec' && name !== 'dict') {
    throw new Error('OCR 资源名称不合法')
  }
  const publicDir = process.env.VITE_PUBLIC ?? ''
  const bytes = await fs.readFile(path.join(publicDir, 'ocr', files[name]))
  return new Uint8Array(bytes)
})

handle('pdf:print', async (_event, targetPath: unknown) => {
  if (typeof targetPath !== 'string' || !await allowedFile(targetPath)) return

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

handle('app:open-path', async (_event, targetPath: unknown) => {
  if (typeof targetPath === 'string' && await allowedFile(targetPath)) {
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
    if (process.platform === 'darwin' && app.dock) {
      app.dock.setIcon(path.join(process.env.APP_ROOT!, 'build', 'icon.png'))
    }
    protocol.registerFileProtocol('pdfview', async (request, callback) => {
      try {
        const url = new URL(request.url)
        const targetPath = url.searchParams.get('path')
        if (url.hostname !== 'local' || !targetPath || !await allowedFile(targetPath)) {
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
