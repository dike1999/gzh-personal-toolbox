import { BrowserWindow, dialog, ipcMain } from 'electron'
import { promises as fs } from 'node:fs'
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
  void pruneLegacySiteKeys()

  ipcMain.handle('settings:get', async (): Promise<SensitiveSettingsResult> => settingsResult())

  ipcMain.handle('settings:save', async (_event, incoming: unknown) => {
    return saveSettings(incoming as AppSensitiveSettings)
  })

  ipcMain.handle(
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
      return { canceled: result.canceled || !result.filePaths[0], path: result.filePaths[0] ?? '' }
    },
  )

  ipcMain.handle(
    'settings:import',
    async (_event, kind: unknown, filePath: unknown): Promise<SensitiveSettingsResult> => {
      if (
        (kind !== 'legacy' && kind !== 'raProcess' && kind !== 'all') ||
        typeof filePath !== 'string' ||
        !filePath
      ) {
        throw new Error('导入参数不合法')
      }
      return importSettingsFile(kind, filePath)
    },
  )

  ipcMain.handle('settings:export', async (event): Promise<LocalPathPickResult> => {
    const options: Electron.SaveDialogOptions = {
      title: '导出应用配置',
      defaultPath: 'sensitive-settings.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    }
    const parent = BrowserWindow.fromWebContents(event.sender)
    const result = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return { canceled: true, path: '' }
    await fs.writeFile(result.filePath, JSON.stringify(readSettings(), null, 2), 'utf8')
    return { canceled: false, path: result.filePath }
  })

  ipcMain.handle('settings:path', async () => getStoragePath())
}
