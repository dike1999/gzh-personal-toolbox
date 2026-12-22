import { grantFile, grantFolder } from './access'
import { app, ipcMain, type IpcMainInvokeEvent, type BrowserWindow } from 'electron'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { PdfFileInfo } from '../src/shared/types'

const keys = new Set(['print', 'watermark', 'rename', 'docRename', 'tasks'])

export function registerWorkspace(getWindow: () => BrowserWindow | null) {
  const saves = new Map<string, Promise<void>>()
  function verify(event: IpcMainInvokeEvent) {
    const contents = getWindow()?.webContents
    if (!contents || event.sender !== contents || event.senderFrame !== contents.mainFrame) {
      throw new Error('仅允许主窗口操作')
    }
  }
  function location(event: IpcMainInvokeEvent, key: unknown) {
    verify(event)
    if (typeof key !== 'string' || !keys.has(key)) throw new Error('无效的历史记录')
    return path.join(app.getPath('userData'), 'history', key + '.json')
  }
  ipcMain.handle('workspace:history', async (event, key: unknown) => {
    const file = location(event, key)
    await saves.get(file)
    try {
      return await fs.readFile(file, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ''
      throw new Error('读取历史记录失败')
    }
  })
  ipcMain.handle('workspace:save-history', async (event, key: unknown, content: unknown) => {
    const file = location(event, key)
    if (typeof content !== 'string' || content.length > 8_000_000) throw new Error('历史记录不可用或过大')
    JSON.parse(content)
    const save = (saves.get(file) ?? Promise.resolve()).catch(() => {}).then(async () => {
      const temp = file + '.' + randomUUID()
      await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
      try {
        await fs.writeFile(temp, content, { mode: 0o600, flag: 'wx' })
        await fs.rename(temp, file)
      } catch {
        await fs.rm(temp, { force: true }).catch(() => {})
        throw new Error('保存历史记录失败')
      }
    })
    saves.set(file, save)
    try {
      await save
    } finally {
      if (saves.get(file) === save) saves.delete(file)
    }
  })
  ipcMain.handle('workspace:drop', async (event, paths: unknown, documents: unknown) => {
    verify(event)
    if (!Array.isArray(paths) || paths.length > 5000) throw new Error('一次最多导入 5000 项')
    const files: PdfFileInfo[] = []
    const visited = new Set<string>()
    const extensions = documents === true ? /\.(pdf|docx?)$/i : /\.pdf$/i
    async function visit(target: string, root: string) {
      if (visited.has(target)) return
      if (visited.size >= 20000 || files.length >= 5000) throw new Error('目录过大，请分批导入')
      visited.add(target)
      const stat = await fs.lstat(target)
      if (stat.isSymbolicLink()) return
      if (stat.isDirectory()) {
        for (const name of (await fs.readdir(target)).sort()) {
          if (!name.startsWith('.') && !name.startsWith('~$')) await visit(path.join(target, name), root)
        }
      } else if (stat.isFile() && extensions.test(target)) {
        await grantFile(target)
        if (documents) await grantFolder(path.dirname(target))
        files.push({ path: target, name: path.basename(target), size: stat.size, relativePath: path.relative(root, target) })
      }
    }
    for (const value of paths) {
      if (typeof value !== 'string' || !path.isAbsolute(value)) throw new Error('拖入路径无效')
      const target = path.resolve(value)
      if (target === path.parse(target).root) throw new Error('请选择具体文件夹')
      await visit(target, path.dirname(target))
    }
    return files
  })
}
