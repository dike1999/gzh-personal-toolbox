import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type {
  EmailDraftOptions,
  LocalPathPickResult,
  SpArchiveOptions,
} from '../../src/shared/types'
import { runEmailDraft } from './emailDraft'
import { previewArchive, runArchive } from './spArchive'
import { loadToolConfig, requireRaProcessSettings } from './config'

function parentWindow(sender: Electron.WebContents): BrowserWindow | null {
  return BrowserWindow.fromWebContents(sender)
}

export function registerLocalToolsIpc(): void {
  ipcMain.handle('local-tools:pick-config', async (event): Promise<LocalPathPickResult> => {
    const options: Electron.OpenDialogOptions = {
      title: '选择 config.json',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    }
    const parent = parentWindow(event.sender)
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options)
    return {
      canceled: result.canceled || !result.filePaths[0],
      path: result.filePaths[0] ?? '',
    }
  })

  ipcMain.handle('local-tools:load-config', async (_event, configPath: unknown) => {
    void configPath
    return loadToolConfig()
  })

  ipcMain.handle('local-tools:pick-excel', async (event): Promise<LocalPathPickResult> => {
    const options: Electron.OpenDialogOptions = {
      title: '选择 Excel 文件',
      properties: ['openFile'],
      filters: [{ name: 'Excel', extensions: ['xlsx', 'xlsm'] }],
    }
    const parent = parentWindow(event.sender)
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options)
    return {
      canceled: result.canceled || !result.filePaths[0],
      path: result.filePaths[0] ?? '',
    }
  })

  ipcMain.handle('local-tools:pick-folder', async (event): Promise<LocalPathPickResult> => {
    const options: Electron.OpenDialogOptions = {
      title: '选择文件夹',
      properties: ['openDirectory'],
    }
    const parent = parentWindow(event.sender)
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options)
    return {
      canceled: result.canceled || !result.filePaths[0],
      path: result.filePaths[0] ?? '',
    }
  })

  ipcMain.handle('sp-archive:preview', async (_event, excelPath: unknown) => {
    if (typeof excelPath !== 'string' || !excelPath) {
      throw new Error('请选择汇总 Excel')
    }
    return previewArchive(excelPath)
  })

  ipcMain.handle('sp-archive:find-summary', async (_event, folderPath: unknown): Promise<LocalPathPickResult> => {
    if (typeof folderPath !== 'string' || !folderPath) {
      return { canceled: true, path: '' }
    }
    const now = new Date()
    const pad = (value: number) => String(value).padStart(2, '0')
    const today = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
    const pattern = requireRaProcessSettings().summaryFilePattern
    const expected = path.join(folderPath, pattern.replace('{date}', today))
    try {
      await fs.access(expected)
      return { canceled: false, path: expected }
    } catch {
      // fall back to newest matching file
    }
    try {
      const names = await fs.readdir(folderPath)
      const regex = new RegExp(
        `^${pattern
          .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          .replace('\\{date\\}', '.*')}$`,
      )
      const candidates = names.filter((name) => regex.test(name) && !name.startsWith('~$'))
      const stats = await Promise.all(
        candidates.map(async (name) => ({
          name,
          mtime: (await fs.stat(path.join(folderPath, name))).mtimeMs,
        })),
      )
      stats.sort((a, b) => b.mtime - a.mtime)
      if (stats[0]) return { canceled: false, path: path.join(folderPath, stats[0].name) }
    } catch {
      // ignore
    }
    return { canceled: true, path: '' }
  })

  ipcMain.handle('sp-archive:run', async (event, raw: unknown) => {
    const options = raw as Partial<SpArchiveOptions>
    if (
      typeof options.excelPath !== 'string' ||
      !options.excelPath ||
      typeof options.archiveBase !== 'string' ||
      !options.archiveBase
    ) {
      throw new Error('请选择汇总 Excel 和存档根目录')
    }
    return runArchive({
      configPath: typeof options.configPath === 'string' ? options.configPath : undefined,
      excelPath: options.excelPath,
      archiveBase: options.archiveBase,
      companyFolder: String(options.companyFolder ?? '').trim(),
      writeBack: options.writeBack === true,
      enableArchive: options.enableArchive !== false,
      enableUpload: options.enableUpload !== false,
    }, (line) => {
      if (!event.sender.isDestroyed()) event.sender.send('sp-archive:log', line)
    }, (stage) => {
      if (!event.sender.isDestroyed()) event.sender.send('sp-archive:stage', stage)
    })
  })

  ipcMain.handle('email-draft:run', async (event, raw: unknown) => {
    const options = raw as Partial<EmailDraftOptions>
    return runEmailDraft({
      configPath: typeof options.configPath === 'string' ? options.configPath : undefined,
      trackingPath: options.trackingPath ?? '',
      lookupPath: options.lookupPath ?? '',
      todayFolder: options.todayFolder ?? '',
      outputDir: options.outputDir ?? '',
      recursive: options.recursive !== false,
      signatureName: options.signatureName,
      downloadTracking: options.downloadTracking !== false,
      createOutlookDrafts: options.createOutlookDrafts !== false,
      exportEmlBackup: options.exportEmlBackup === true,
    }, (line) => {
      if (!event.sender.isDestroyed()) event.sender.send('email-draft:log', line)
    }, (stage) => {
      if (!event.sender.isDestroyed()) event.sender.send('email-draft:stage', stage)
    })
  })

  ipcMain.handle('local-tools:show-in-folder', async (_event, targetPath: unknown) => {
    if (typeof targetPath === 'string' && targetPath) shell.showItemInFolder(targetPath)
  })
}
