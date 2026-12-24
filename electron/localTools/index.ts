import { allowedAnyFile, allowedFolder, grantAnyFile, grantFile, grantFolder, handle, validPath } from '../access'
import { BrowserWindow, dialog, shell } from 'electron'
import { findSummary } from './output'
import type {
  EmailDraftOptions,
  LocalPathPickResult,
  SpArchiveOptions,
  SpArchiveRunResult,
  EmailDraftRunResult,
} from '../../src/shared/types'
import { runEmailDraft } from './emailDraft'
import { previewArchive, runArchive } from './spArchive'
import { loadToolConfig, requireRaProcessSettings } from './config'

function parentWindow(sender: Electron.WebContents): BrowserWindow | null {
  return BrowserWindow.fromWebContents(sender)
}

async function grantConfiguredPaths(config: ReturnType<typeof loadToolConfig>): Promise<void> {
  await grantAnyFile(config.configPath).catch(() => undefined)
  const files = [config.profile.submissionTrackerPath, config.profile.approvalTrackerPath, config.profile.peopleMappingPath]
  const folders = [config.profile.todayFileFolder, config.profile.chromeDownloadDir, config.profile.archiveBasePrefix]
  await Promise.all(files.filter(Boolean).map((file) => grantAnyFile(file).catch(() => undefined)))
  await Promise.all(folders.filter(Boolean).map((folder) => grantFolder(folder).catch(() => undefined)))
}

export function registerLocalToolsIpc(): void {
  handle('local-tools:pick-config', async (event): Promise<LocalPathPickResult> => {
    const options: Electron.OpenDialogOptions = {
      title: '选择 config.json',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    }
    const parent = parentWindow(event.sender)
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options)
    if (!result.canceled && result.filePaths[0]) await grantAnyFile(result.filePaths[0])
    return {
      canceled: result.canceled || !result.filePaths[0],
      path: result.filePaths[0] ?? '',
    }
  })

  handle('local-tools:load-config', async (_event, configPath: unknown) => {
    if (typeof configPath === 'string' && configPath && !await allowedAnyFile(configPath)) {
      throw new Error('配置文件路径不合法')
    }
    const config = loadToolConfig()
    await grantConfiguredPaths(config)
    return config
  })

  handle('local-tools:pick-excel', async (event): Promise<LocalPathPickResult> => {
    const options: Electron.OpenDialogOptions = {
      title: '选择 Excel 文件',
      properties: ['openFile'],
      filters: [{ name: 'Excel', extensions: ['xlsx', 'xlsm'] }],
    }
    const parent = parentWindow(event.sender)
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options)
    if (!result.canceled && result.filePaths[0]) await grantAnyFile(result.filePaths[0])
    return {
      canceled: result.canceled || !result.filePaths[0],
      path: result.filePaths[0] ?? '',
    }
  })

  handle('local-tools:pick-folder', async (event): Promise<LocalPathPickResult> => {
    const options: Electron.OpenDialogOptions = {
      title: '选择文件夹',
      properties: ['openDirectory'],
    }
    const parent = parentWindow(event.sender)
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options)
    if (!result.canceled && result.filePaths[0]) await grantFolder(result.filePaths[0])
    return {
      canceled: result.canceled || !result.filePaths[0],
      path: result.filePaths[0] ?? '',
    }
  })

  handle('sp-archive:preview', async (_event, excelPath: unknown) => {
    if (typeof excelPath !== 'string' || !await allowedAnyFile(excelPath)) {
      throw new Error('请选择汇总 Excel')
    }
    return previewArchive(excelPath)
  })

  handle('sp-archive:find-summary', async (_event, folderPath: unknown): Promise<LocalPathPickResult> => {
    if (typeof folderPath !== 'string' || !await allowedFolder(folderPath)) {
      return { canceled: true, path: '' }
    }
    const result = await findSummary(folderPath, requireRaProcessSettings().summaryFilePattern)
    if (!result.canceled && result.path) await grantAnyFile(result.path)
    return result
  })

  const running = new Map<string, AbortController>()
  let lastArchive: SpArchiveRunResult | undefined
  let lastEmail: EmailDraftRunResult | undefined
  async function execute<T>(kind: string, action: (signal: AbortSignal) => Promise<T>) {
    if (running.has(kind)) throw new Error('当前工具已有运行中的任务')
    const controller = new AbortController()
    running.set(kind, controller)
    try {
      return await action(controller.signal)
    } finally {
      running.delete(kind)
    }
  }
  handle('local-tools:cancel', (_event, kind: string) => {
    running.get(kind)?.abort(new Error('任务已取消，已完成的操作仍然保留'))
  })

  handle('sp-archive:run', async (event, raw: unknown) => {
    const options = raw as Partial<SpArchiveOptions>
    if (
      typeof options.excelPath !== 'string' ||
      !options.excelPath ||
      typeof options.archiveBase !== 'string' ||
      !options.archiveBase ||
      !await allowedAnyFile(options.excelPath) ||
      !validPath(options.archiveBase) ||
      !await allowedFolder(options.archiveBase) ||
      (options.configPath !== undefined && (typeof options.configPath !== 'string' || !await allowedAnyFile(options.configPath)))
    ) {
      throw new Error('请选择汇总 Excel 和存档根目录')
    }
    const { excelPath, archiveBase } = options
    return execute('sp-archive', async signal => {
      const previous = options.retryFailed ? lastArchive : undefined
      if (options.retryFailed && !previous) throw new Error('没有可重试的记录')
      const result = await runArchive({
        configPath: typeof options.configPath === 'string' ? options.configPath : undefined,
        excelPath,
        archiveBase,
        companyFolder: String(options.companyFolder ?? '').trim(),
        writeBack: options.writeBack === true,
        enableArchive: options.enableArchive !== false,
        enableUpload: options.enableUpload !== false,
      }, (line) => {
        if (!event.sender.isDestroyed()) event.sender.send('sp-archive:log', line)
      }, (stage) => {
        if (!event.sender.isDestroyed()) event.sender.send('sp-archive:stage', stage)
      }, signal, previous)
      await grantFile(result.outputExcelPath).catch(() => undefined)
      lastArchive = result
      return result
    })
  })

  handle('email-draft:run', async (event, raw: unknown) => {
    const options = raw as Partial<EmailDraftOptions>
    if (
      typeof options.trackingPath !== 'string' || !await allowedAnyFile(options.trackingPath) ||
      typeof options.lookupPath !== 'string' || !await allowedAnyFile(options.lookupPath) ||
      typeof options.todayFolder !== 'string' || !await allowedFolder(options.todayFolder) ||
      typeof options.outputDir !== 'string' || !await allowedFolder(options.outputDir) ||
      (options.configPath !== undefined && (typeof options.configPath !== 'string' || !await allowedAnyFile(options.configPath)))
    ) throw new Error('邮件草稿路径不合法，请重新选择输入和输出位置')
    return execute('email-draft', async signal => {
      const previous = options.retryFailed ? lastEmail : undefined
      if (options.retryFailed && !previous) throw new Error('没有可重试的记录')
      const result = await runEmailDraft({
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
      }, signal, previous)
      await grantFile(result.outputExcelPath).catch(() => undefined)
      lastEmail = result
      return result
    })
  })

  handle('local-tools:show-in-folder', async (_event, targetPath: unknown) => {
    if (typeof targetPath === 'string' && await allowedAnyFile(targetPath)) shell.showItemInFolder(targetPath)
  })
}
