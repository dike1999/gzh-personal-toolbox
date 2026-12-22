import { app, BrowserWindow, dialog, ipcMain, protocol, shell } from 'electron'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { PdfProcessError, inspectPdf } from './pdf/processor'
import type {
  PdfBatchResponse,
  PdfFileInfo,
  PdfFolderPickResult,
  PdfInspectResponse,
  PdfOutputOptions,
  WatermarkOptions,
  WatermarkResponse,
} from '../src/shared/types'
import { runPdfBatch } from './pdf/batch'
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

ipcMain.handle('pdf:pick-files', async (event): Promise<PdfFileInfo[]> => {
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

ipcMain.handle('pdf:pick-folder', async (event): Promise<PdfFolderPickResult> => {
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

  return { canceled: false, folderPath, files: await collectPdfFiles(folderPath) }
})

ipcMain.handle('pdf:pick-output-dir', async (event): Promise<string | null> => {
  const dialogOptions: Electron.OpenDialogOptions = {
    title: '选择另存为新文件的目录',
    properties: ['openDirectory', 'createDirectory'],
  }
  const parent = parentWindow(event.sender)
  const result = parent
    ? await dialog.showOpenDialog(parent, dialogOptions)
    : await dialog.showOpenDialog(dialogOptions)

  return result.canceled ? null : (result.filePaths[0] ?? null)
})

const activePdfJobs = new Map<string, AbortController>()

ipcMain.handle('pdf:cancel-batch', (event, kind: unknown) => {
  if (kind !== 'print' && kind !== 'watermark') return
  activePdfJobs.get(`${event.sender.id}:${kind}`)?.abort()
})

async function executeBatch(
  sender: Electron.WebContents, paths: string[], options: PdfOutputOptions | WatermarkOptions,
): Promise<PdfBatchResponse> {
  const kind = 'watermark' in options ? 'watermark' : 'print'
  const key = `${sender.id}:${kind}`
  if (activePdfJobs.has(key)) return { ok: false, code: 'invalid', message: '已有任务正在运行' }
  const controller = new AbortController()
  const stop = () => controller.abort()
  sender.once('destroyed', stop)
  activePdfJobs.set(key, controller)
  try {
    const result = await runPdfBatch(paths, options, {
      signal: controller.signal,
      progress: state => {
        if (!sender.isDestroyed()) sender.send(kind === 'print' ? 'pdf:batch-progress' : 'watermark:progress', state)
      },
      confirm: async (overwrite, count, signed) => {
        const parent = parentWindow(sender)
        if (!parent) return { approved: false, backup: false }
        const action = overwrite ? '覆盖原文件' : '生成副本'
        const answer = await dialog.showMessageBox(parent, {
          type: 'warning', title: '确认处理 PDF',
          message: `将处理 ${count} 份 PDF，${action}`,
          detail: [
            overwrite ? '原件将被替换，请确认备份选项。' : '原件将保留。',
            signed.length ? `${signed.length} 份文件含数字签名，处理后输出文件的原签名将失效。\n${signed.slice(0, 6).join('\n')}${signed.length > 6 ? '\n…' : ''}` : '',
          ].filter(Boolean).join('\n'),
          ...(overwrite ? { checkboxLabel: '在原目录保留 .bak.pdf 备份', checkboxChecked: true } : {}),
          buttons: ['取消', action], defaultId: 0, cancelId: 0,
        })
        return { approved: answer.response === 1, backup: answer.checkboxChecked }
      },
    })
    return { ok: true, result }
  } catch (error) {
    if (error instanceof PdfProcessError) return { ok: false, code: error.code, message: error.message }
    return { ok: false, code: 'unknown', message: '任务启动失败，请检查文件和参数' }
  } finally {
    sender.removeListener('destroyed', stop)
    activePdfJobs.delete(key)
  }
}

ipcMain.handle(
  'pdf:run-batch',
  async (
    event,
    inputPaths: unknown,
    options: unknown,
  ): Promise<PdfBatchResponse> => {
    if (
      !Array.isArray(inputPaths) ||
      inputPaths.length === 0 ||
      inputPaths.some((item) => typeof item !== 'string' || !item)
    ) {
      return { ok: false, code: 'invalid', message: '请先选择要处理的 PDF 文件' }
    }

    const raw = (options ?? {}) as Partial<PdfOutputOptions>
    if (raw.outputMode !== 'overwrite' && raw.outputMode !== 'suffix') {
      return { ok: false, code: 'invalid', message: '请选择保存方式' }
    }
    const outputOptions: PdfOutputOptions = {
      outputMode: raw.outputMode,
      suffix: typeof raw.suffix === 'string' ? raw.suffix : '',
      outputDir: typeof raw.outputDir === 'string' ? raw.outputDir : '',
    }

    return executeBatch(event.sender, inputPaths as string[], outputOptions)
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

ipcMain.handle('app:preview-rename', (_event, pairs: unknown) => renameBatch(pairs, true))
ipcMain.handle('app:rename', (_event, pairs: unknown) => renameBatch(pairs))

ipcMain.handle(
  'watermark:run',
  async (
    event,
    inputPaths: unknown,
    options: unknown,
  ): Promise<WatermarkResponse> => {
    if (
      !Array.isArray(inputPaths) ||
      inputPaths.length === 0 ||
      inputPaths.some((item) => typeof item !== 'string' || !item)
    ) {
      return { ok: false, code: 'invalid', message: '请先选择要处理的 PDF 文件' }
    }

    const parsed = (options ?? {}) as Partial<WatermarkOptions>
    const watermark = parsed.watermark
    if (
      !watermark ||
      typeof watermark.dataUrl !== 'string' ||
      !watermark.dataUrl ||
      typeof watermark.widthPt !== 'number' ||
      typeof watermark.heightPt !== 'number' ||
      typeof watermark.opacity !== 'number' ||
      typeof watermark.rotation !== 'number'
    ) {
      return { ok: false, code: 'invalid', message: '水印参数不合法' }
    }
    if (parsed.outputMode !== 'overwrite' && parsed.outputMode !== 'suffix') {
      return { ok: false, code: 'invalid', message: '请选择保存方式' }
    }
    if (
      !parsed.layout ||
      !['center', 'position', 'tile', 'custom'].includes(parsed.layout.mode)
    ) {
      return { ok: false, code: 'invalid', message: '水印布局不合法' }
    }
    if (!['all', 'odd', 'even', 'custom'].includes(parsed.pageRange ?? '')) {
      return { ok: false, code: 'invalid', message: '页面范围不合法' }
    }
    if (parsed.pageRange === 'custom' && !String(parsed.customPages ?? '').trim()) {
      return { ok: false, code: 'invalid', message: '请填写自定义页码，例如 1-3,5' }
    }

    if (typeof parsed.suffix !== 'string' || typeof parsed.outputDir !== 'string' ||
        typeof parsed.customPages !== 'string' || typeof parsed.editable !== 'boolean' ||
        !watermark.dataUrl.startsWith('data:image/png;base64,') ||
        ![watermark.widthPt, watermark.heightPt, watermark.opacity, watermark.rotation].every(Number.isFinite) ||
        watermark.widthPt <= 0 || watermark.heightPt <= 0) {
      return { ok: false, code: 'invalid', message: '请检查水印参数和图片格式' }
    }
    return executeBatch(event.sender, inputPaths as string[], parsed as WatermarkOptions)
  },
)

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

ipcMain.handle('pdf:read', async (_event, targetPath: unknown) => {
  if (typeof targetPath !== 'string' || !targetPath) return null
  try {
    const buffer = await fs.readFile(targetPath)
    return new Uint8Array(buffer)
  } catch {
    return null
  }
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
    if (process.platform === 'darwin' && app.dock) {
      app.dock.setIcon(path.join(process.env.APP_ROOT!, 'build', 'icon.png'))
    }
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
