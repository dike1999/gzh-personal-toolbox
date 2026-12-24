import { ipcMain } from 'electron'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { IpcMainInvokeEvent, WebContents } from 'electron'

// Only main-process pickers, dropped files and verified task outputs grant access.
const files = new Map<string, string>()
const folders = new Map<string, string>()
export function validPath(file: unknown): file is string {
  return typeof file === 'string' && !file.includes('\0') && path.isAbsolute(file)
    && path.resolve(file) === file && file !== path.parse(file).root
}
export async function grantFile(file: string) {
  return grantAnyFile(file)
}
export async function grantAnyFile(file: string) {
  if (!validPath(file) || !(await fs.lstat(file)).isFile()) throw new Error('请选择普通文件')
  const canonical = await fs.realpath(file)
  files.set(file, canonical)
  return file
}

export async function validOutputFile(file: unknown, extension = ''): Promise<boolean> {
  if (!validPath(file)) return false
  if (extension && !file.toLowerCase().endsWith(extension.toLowerCase())) return false
  try {
    const parent = path.dirname(file)
    if (!(await fs.lstat(parent)).isDirectory()) return false
    const existing = await fs.lstat(file).catch(() => null)
    return !existing || existing.isFile()
  } catch {
    return false
  }
}
export async function grantFolder(folder: string) {
  if (!validPath(folder) || !(await fs.lstat(folder)).isDirectory()) throw new Error('请选择有效目录')
  folders.set(folder, await fs.realpath(folder))
  return folder
}
export async function allowedFolder(folder: unknown) {
  if (!validPath(folder) || !folders.has(folder)) return false
  return (await fs.realpath(folder).catch(() => null)) === folders.get(folder)
}
export async function allowedFile(file: unknown, documents = false): Promise<boolean> {
  if (!validPath(file) || !files.has(file) || !(documents ? /\.(pdf|docx)$/i : /\.pdf$/i).test(file)) return false
  return allowedAnyFile(file)
}
export async function allowedAnyFile(file: unknown): Promise<boolean> {
  if (!validPath(file) || !files.has(file)) return false
  try {
    return (await fs.lstat(file)).isFile() && await fs.realpath(file) === files.get(file)
  } catch { return false }
}

export function requireMain(event: IpcMainInvokeEvent, main?: WebContents) {
  if (!main || event.sender !== main || event.senderFrame !== main.mainFrame) throw new Error('仅允许主窗口操作')
}

let current: WebContents | undefined
export function trustWindow(contents: WebContents) {
  current = contents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', event => event.preventDefault())
}
export function handle(channel: string, listener: Parameters<typeof ipcMain.handle>[1]) {
  ipcMain.handle(channel, (event, ...args) => {
    requireMain(event, current)
    return listener(event, ...args)
  })
}
