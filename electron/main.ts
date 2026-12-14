import { app, BrowserWindow, dialog, ipcMain, protocol, shell } from 'electron'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { PdfProcessError, inspectPdf, processPdfTo } from './pdf/processor'
import type {
  PdfBatchItem,
  PdfBatchResponse,
  PdfFileInfo,
  PdfFolderPickResult,
  PdfInspectResponse,
  PdfOutputOptions,
  RenameItemResult,
  RenamePair,
  RenameResponse,
  WatermarkOptions,
  WatermarkResponse,
} from '../src/shared/types'
import { runWatermarkBatch } from './pdf/watermark'
import { registerDocRenameIpc } from './docRename'
import { registerLocalToolsIpc } from './localTools'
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

function sanitizeSuffix(raw: string): string {
  const cleaned = raw.trim().replace(/[\\/:*?"<>|]/g, '')
  if (!cleaned) return ''
  return cleaned.startsWith('-') || cleaned.startsWith('_') ? cleaned : `-${cleaned}`
}

async function resolveOutputPath(
  inputPath: string,
  options: PdfOutputOptions,
): Promise<string> {
  if (options.outputMode === 'overwrite') return inputPath

  const suffix = sanitizeSuffix(options.suffix)
  if (!suffix) throw new PdfProcessError('invalid', '请填写输出后缀，例如 -已处理')

  const dir = options.outputDir?.trim() || path.dirname(inputPath)
  try {
    const stat = await fs.stat(dir)
    if (!stat.isDirectory()) throw new Error('not a directory')
  } catch {
    throw new PdfProcessError('io', '输出文件夹不存在，请重新选择')
  }
  const base = path.basename(inputPath, path.extname(inputPath))
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const tail = attempt === 0 ? '' : `_${attempt}`
    const candidate = path.join(dir, `${base}${suffix}${tail}.pdf`)
    try {
      await fs.access(candidate)
    } catch {
      return candidate
    }
  }
  throw new PdfProcessError('io', '同名输出文件过多，无法生成新文件名')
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

    const startedAt = Date.now()
    const items: PdfBatchItem[] = []
    const total = inputPaths.length

    event.sender.send('pdf:batch-progress', {
      done: 0,
      total,
      currentName: '',
    })

    for (const inputPath of inputPaths as string[]) {
      const inputName = path.basename(inputPath)
      try {
        const outputPath = await resolveOutputPath(inputPath, outputOptions)
        const result = await processPdfTo(inputPath, outputPath)
        items.push({
          inputPath,
          inputName,
          ok: true,
          outputPath,
          result,
        })
      } catch (error) {
        const code =
          error instanceof PdfProcessError ? error.code : ('unknown' as const)
        items.push({
          inputPath,
          inputName,
          ok: false,
          code,
          message: (error as Error).message,
        })
      }
      event.sender.send('pdf:batch-progress', {
        done: items.length,
        total,
        currentName: inputName,
      })
    }

    return {
      ok: true,
      result: {
        total: items.length,
        succeeded: items.filter((item) => item.ok).length,
        failed: items.filter((item) => !item.ok).length,
        items,
        durationMs: Date.now() - startedAt,
      },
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

ipcMain.handle('app:rename', async (_event, pairs: unknown): Promise<RenameResponse> => {
  if (
    !Array.isArray(pairs) ||
    pairs.length === 0 ||
    pairs.some(
      (pair) =>
        typeof pair !== 'object' ||
        pair === null ||
        typeof (pair as RenamePair).from !== 'string' ||
        typeof (pair as RenamePair).to !== 'string' ||
        !(pair as RenamePair).from ||
        !(pair as RenamePair).to,
    )
  ) {
    return { ok: false, code: 'invalid', message: '重命名参数不合法' }
  }

  const items: RenameItemResult[] = []

  for (const pair of pairs as RenamePair[]) {
    if (pair.from === pair.to) continue
    try {
      try {
        await fs.access(pair.to)
        items.push({ from: pair.from, to: pair.to, ok: false, message: '目标文件名已存在' })
        continue
      } catch {
        // target does not exist
      }
      await fs.rename(pair.from, pair.to)
      items.push({ from: pair.from, to: pair.to, ok: true })
    } catch (error) {
      items.push({
        from: pair.from,
        to: pair.to,
        ok: false,
        message: (error as Error).message,
      })
    }
  }

  return {
    ok: true,
    result: {
      total: items.length,
      renamed: items.filter((item) => item.ok).length,
      failed: items.filter((item) => !item.ok).length,
      items,
    },
  }
})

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

    try {
      const result = await runWatermarkBatch(
        inputPaths as string[],
        parsed as WatermarkOptions,
        (done, total, currentName) =>
          event.sender.send('watermark:progress', { done, total, currentName }),
      )
      return { ok: true, result }
    } catch (error) {
      return {
        ok: false,
        code: 'unknown',
        message: (error as Error).message,
      }
    }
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
