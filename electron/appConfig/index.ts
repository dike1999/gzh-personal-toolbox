import { allowedAnyFile, grantAnyFile, handle, validOutputFile } from '../access'
import { BrowserWindow, dialog } from 'electron'
import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type {
  AppSensitiveSettings,
  LocalPathPickResult,
  SensitiveSettingsResult,
} from '../../src/shared/types'
import {
  getStoragePath,
  importSettingsFile,
  pruneLegacySiteKeys,
  readSettings,
  saveSettings,
  settingsResult,
} from './store'

export function registerAppConfigIpc(): void {
  let selectedJson: string | undefined
  void pruneLegacySiteKeys()

  handle('settings:get', async (): Promise<SensitiveSettingsResult> => settingsResult())

  handle('settings:save', async (_event, incoming: unknown) => {
    return saveSettings(incoming as AppSensitiveSettings)
  })

  handle(
    'settings:pick-json',
    async (event): Promise<LocalPathPickResult> => {
      const options: Electron.OpenDialogOptions = {
        title: '选择 JSON 配置文件',
        properties: ['openFile'],
        filters: [{ name: 'JSON', extensions: ['json'] }],
      }
      const parent = BrowserWindow.fromWebContents(event.sender)
      const result = parent
        ? await dialog.showOpenDialog(parent, options)
        : await dialog.showOpenDialog(options)
      selectedJson = undefined
      if (!result.canceled && result.filePaths[0]) {
        try {
          await grantAnyFile(result.filePaths[0])
          selectedJson = result.filePaths[0]
        } catch {
          selectedJson = undefined
        }
      }
      return { canceled: result.canceled || !selectedJson, path: selectedJson ?? '' }
    },
  )

  handle(
    'settings:import',
    async (event, kind: unknown, filePath: unknown): Promise<SensitiveSettingsResult | null> => {
      if (
        (kind !== 'legacy' && kind !== 'raProcess' && kind !== 'all') ||
        typeof filePath !== 'string' ||
        !filePath || filePath !== selectedJson || !/\.json$/i.test(filePath) || !(await allowedAnyFile(filePath))
      ) {
        throw new Error('导入参数不合法')
      }
      selectedJson = undefined
      return importSettingsFile(kind, filePath, async modules => {
        const options: Electron.MessageBoxOptions = {
          type: 'warning',
          title: '导入完整配置',
          message: '导入将替换以下配置模块',
          detail: `${modules.join('\n')}\n\n未列出的配置保持不变。`,
          buttons: ['取消', '确认导入'],
          defaultId: 0,
          cancelId: 0,
        }
        const parent = BrowserWindow.fromWebContents(event.sender)
        const result = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options)
        return result.response === 1
      })
    },
  )

  handle('settings:export', async (event): Promise<LocalPathPickResult> => {
    const options: Electron.SaveDialogOptions = {
      title: '导出应用配置',
      defaultPath: 'sensitive-settings.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    }
    const parent = BrowserWindow.fromWebContents(event.sender)
    const result = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath || !(await validOutputFile(result.filePath, '.json'))) {
      return { canceled: true, path: '' }
    }
    const target = result.filePath
    const temporary = path.join(path.dirname(target), `.${path.basename(target)}.${randomUUID()}.tmp`)
    try {
      await fs.writeFile(temporary, JSON.stringify(readSettings(), null, 2), { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      await fs.rename(temporary, target)
    } finally {
      await fs.unlink(temporary).catch(() => undefined)
    }
    return { canceled: false, path: target }
  })

  handle('settings:path', async () => getStoragePath())
}
