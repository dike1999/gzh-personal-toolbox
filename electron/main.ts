import { app, BrowserWindow, dialog, Menu, Notification, powerSaveBlocker, protocol, screen, shell } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { PdfProcessError } from './pdf/processor'
import type {
  PdfFileInfo,
  PdfFolderPickResult,
  PdfInspectResponse,
} from '../src/shared/types'
import { registerPdfJobs } from './pdf/jobs'
import { disposePdfWorkers, executeInWorker } from './pdf/pool'
import { handle, allowedAnyFile, allowedFile, grantFile, grantFolder, trustWindow } from './access'
import { registerDocRenameIpc } from './docRename'
import { renameBatch } from './rename/service'
import { registerLocalToolsIpc } from './localTools'
import { registerWorkspace } from './workspace'
import { registerAppConfigIpc } from './appConfig'
import { registerCiphertextIpc } from './ciphertext'
import { registerCompareIpc } from './compare'
import { dialogDefaultPath, rememberDialogDir } from './dialogDir'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'pdfview',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
])

if (process.env.GZH_DISABLE_GPU === '1') {
  app.disableHardwareAcceleration()
}

registerPdfJobs()
registerDocRenameIpc()
registerLocalToolsIpc()
registerAppConfigIpc()
registerCiphertextIpc()
registerCompareIpc()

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

handle('workspace:task-feedback', async (_event, state: unknown) => {
  if (!state || typeof state !== 'object') return
  const running = (state as { running?: unknown }).running === true
  const rawProgress = (state as { progress?: unknown }).progress
  const target = win
  if (target && !target.isDestroyed() && process.platform === 'win32') {
    if (running) {
      const fraction = typeof rawProgress === 'number' && Number.isFinite(rawProgress)
        ? Math.max(0, Math.min(1, rawProgress))
        : null
      target.setProgressBar(fraction === null ? 2 : fraction, { mode: fraction === null ? 'indeterminate' : 'normal' })
    } else {
      target.setProgressBar(-1)
    }
  }
  if (running) {
    if (powerBlockerId === null || !powerSaveBlocker.isStarted(powerBlockerId)) {
      powerBlockerId = powerSaveBlocker.start('prevent-app-suspension')
    }
  } else {
    stopPowerBlocker()
  }
})

handle('workspace:task-complete', async (_event, feedback: unknown) => {
  if (!feedback || typeof feedback !== 'object') return
  const rawTitle = (feedback as { title?: unknown }).title
  const rawBody = (feedback as { body?: unknown }).body
  const title = typeof rawTitle === 'string' ? rawTitle.slice(0, 120) : '任务已完成'
  const body = typeof rawBody === 'string' ? rawBody.slice(0, 300) : ''
  const target = win
  if (!target || target.isDestroyed() || target.isFocused()) return
  target.flashFrame(true)
  if (!Notification.isSupported()) return
  const notice = new Notification({ title, body })
  notice.on('click', () => {
    if (!win || win.isDestroyed()) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  })
  notice.show()
})

const DEFAULT_WINDOW = { width: 1180, height: 820 }
const MIN_WINDOW = { width: 900, height: 640 }

interface SavedWindowState {
  x?: number
  y?: number
  width: number
  height: number
  maximized: boolean
}

let powerBlockerId: number | null = null

function stopPowerBlocker(): void {
  if (powerBlockerId === null) return
  if (powerSaveBlocker.isStarted(powerBlockerId)) powerSaveBlocker.stop(powerBlockerId)
  powerBlockerId = null
}

function windowStateFile(): string {
  return path.join(app.getPath('userData'), 'window-state.json')
}

async function loadWindowState(): Promise<SavedWindowState | null> {
  try {
    const parsed = JSON.parse(await fs.readFile(windowStateFile(), 'utf8')) as Partial<SavedWindowState>
    if (!parsed || typeof parsed !== 'object') return null
    const width = Number(parsed.width)
    const height = Number(parsed.height)
    if (!Number.isFinite(width) || !Number.isFinite(height)) return null
    return {
      x: Number.isFinite(parsed.x) ? Number(parsed.x) : undefined,
      y: Number.isFinite(parsed.y) ? Number(parsed.y) : undefined,
      width: Math.max(MIN_WINDOW.width, Math.min(4096, Math.round(width))),
      height: Math.max(MIN_WINDOW.height, Math.min(3072, Math.round(height))),
      maximized: parsed.maximized === true,
    }
  } catch {
    return null
  }
}

function visibleWindowBounds(state: SavedWindowState | null): { x?: number; y?: number; width: number; height: number } {
  if (!state) return { ...DEFAULT_WINDOW }
  if (state.x !== undefined && state.y !== undefined) {
    const rect = { x: state.x, y: state.y, width: state.width, height: state.height }
    const visible = screen.getAllDisplays().some((display) => {
      const area = display.workArea
      const overlapWidth = Math.min(rect.x + rect.width, area.x + area.width) - Math.max(rect.x, area.x)
      const overlapHeight = Math.min(rect.y + rect.height, area.y + area.height) - Math.max(rect.y, area.y)
      return overlapWidth >= 240 && overlapHeight >= 160
    })
    if (visible) return rect
  }
  return { width: state.width, height: state.height }
}

function saveWindowState(target: BrowserWindow): void {
  if (target.isDestroyed()) return
  const maximized = target.isMaximized()
  const bounds = target.getNormalBounds()
  const file = windowStateFile()
  const temp = file + '.' + process.pid + '.' + Date.now()
  try {
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    writeFileSync(temp, JSON.stringify({
      x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, maximized,
    }), { mode: 0o600 })
    renameSync(temp, file)
  } catch {
    try {
      rmSync(temp, { force: true })
    } catch {
      // Ignore cleanup failures for temporary state files.
    }
  }
}

async function createWindow() {
  if (win && !win.isDestroyed()) return
  const saved = await loadWindowState()
  if (win && !win.isDestroyed()) return
  const bounds = visibleWindowBounds(saved)
  const initialMaximized = saved?.maximized === true
  const created = new BrowserWindow({
    title: 'GZH · 个人工具箱',
    icon: path.join(process.env.APP_ROOT, 'build', 'icon.png'),
    width: bounds.width,
    height: bounds.height,
    ...(bounds.x !== undefined && bounds.y !== undefined ? { x: bounds.x, y: bounds.y } : {}),
    minWidth: MIN_WINDOW.width,
    minHeight: MIN_WINDOW.height,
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
  win = created

  trustWindow(created.webContents)
  created.webContents.on('will-prevent-unload', event => {
    const response = dialog.showMessageBoxSync(created, {
      type: 'warning',
      message: '仍有任务正在执行',
      detail: '关闭窗口会中断处理，已完成的操作将保留。',
      buttons: ['继续处理', '关闭窗口'],
      defaultId: 0,
      cancelId: 0,
    })
    if (response === 1) event.preventDefault()
  })
  created.webContents.on('context-menu', (_event, params) => {
    const items: MenuItemConstructorOptions[] = []
    if (params.isEditable) {
      items.push(
        { role: 'cut', label: '剪切', enabled: params.editFlags.canCut },
        { role: 'copy', label: '复制', enabled: params.editFlags.canCopy },
        { role: 'paste', label: '粘贴', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { role: 'selectAll', label: '全选', enabled: params.editFlags.canSelectAll },
      )
    } else if (params.selectionText.trim()) {
      items.push({ role: 'copy', label: '复制', enabled: params.editFlags.canCopy })
    }
    if (!items.length) return
    Menu.buildFromTemplate(items).popup({ window: created })
  })
  let revealed = false
  const reveal = () => {
    if (created.isDestroyed() || revealed) return
    revealed = true
    if (initialMaximized) created.maximize()
    created.show()
  }
  const showFallback = setTimeout(() => {
    if (!created.isDestroyed() && !created.isVisible()) reveal()
  }, 8000)
  created.once('ready-to-show', () => {
    clearTimeout(showFallback)
    reveal()
  })
  created.on('focus', () => created.flashFrame(false))
  created.on('close', () => {
    saveWindowState(created)
  })
  let stateTimer: NodeJS.Timeout | undefined
  const scheduleStateSave = () => {
    if (stateTimer) clearTimeout(stateTimer)
    stateTimer = setTimeout(() => saveWindowState(created), 250)
  }
  created.on('resize', scheduleStateSave)
  created.on('move', scheduleStateSave)
  created.on('maximize', scheduleStateSave)
  created.on('unmaximize', scheduleStateSave)
  created.on('closed', () => {
    clearTimeout(showFallback)
    if (stateTimer) clearTimeout(stateTimer)
    if (win === created) win = null
    stopPowerBlocker()
  })

  if (VITE_DEV_SERVER_URL) {
    void created.loadURL(VITE_DEV_SERVER_URL)
  } else {
    void created.loadFile(path.join(RENDERER_DIST, 'index.html'))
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
    defaultPath: await dialogDefaultPath('pdf-files'),
  }
  const parent = parentWindow(event.sender)
  const result = parent
    ? await dialog.showOpenDialog(parent, dialogOptions)
    : await dialog.showOpenDialog(dialogOptions)

  if (result.canceled || result.filePaths.length === 0) return []
  void rememberDialogDir('pdf-files', path.dirname(result.filePaths[0]))
  return Promise.all(result.filePaths.map((filePath) => toFileInfo(filePath)))
})

handle('pdf:pick-folder', async (event): Promise<PdfFolderPickResult> => {
  const dialogOptions: Electron.OpenDialogOptions = {
    title: '选择包含 PDF 的文件夹（含子文件夹）',
    properties: ['openDirectory'],
    defaultPath: await dialogDefaultPath('pdf-folder'),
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
  void rememberDialogDir('pdf-folder', folderPath)
  return { canceled: false, folderPath, files: await collectPdfFiles(folderPath) }
})

handle('pdf:pick-output-dir', async (event): Promise<string | null> => {
  const dialogOptions: Electron.OpenDialogOptions = {
    title: '选择另存为新文件的目录',
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: await dialogDefaultPath('pdf-output'),
  }
  const parent = parentWindow(event.sender)
  const result = parent
    ? await dialog.showOpenDialog(parent, dialogOptions)
    : await dialog.showOpenDialog(dialogOptions)

  if (result.canceled || !result.filePaths[0]) return null
  const folder = await grantFolder(result.filePaths[0])
  void rememberDialogDir('pdf-output', folder)
  return folder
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
  if (typeof targetPath === 'string' && await allowedAnyFile(targetPath)) {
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
      sandbox: true,
      webSecurity: true,
    },
  })

  preview.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  preview.webContents.on('will-navigate', (event) => event.preventDefault())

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
    det: 'PP-OCRv5_mobile_det_onnx_infer.tar',
    rec: 'PP-OCRv5_mobile_rec_onnx_infer.tar',
  } as const
  if (name !== 'det' && name !== 'rec') {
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
  if (typeof targetPath === 'string' && await allowedAnyFile(targetPath)) {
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
      void createWindow()
    }
  })

  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId('com.dike.personal-toolbox')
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

    void createWindow()
  })

  app.on('will-quit', () => {
    stopPowerBlocker()
    disposePdfWorkers()
  })
}
