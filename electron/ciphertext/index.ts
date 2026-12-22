import { allowedFile, allowedFolder, grantFile, grantFolder, handle } from '../access'
import { BrowserWindow, dialog, shell } from 'electron'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { executeInWorker } from '../pdf/pool'
import { readCipherPdf } from './assemble'
import type { CiphertextAssemblePage, LocalPathPickResult } from '../../src/shared/types'

function parentWindow(sender: Electron.WebContents): BrowserWindow | null {
  return BrowserWindow.fromWebContents(sender)
}

async function pickPdfFiles(
  sender: Electron.WebContents,
): Promise<LocalPathPickResult[]> {
  const parent = parentWindow(sender)
  const options: Electron.OpenDialogOptions = {
    title: '选择 PDF 文件',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  }
  const result = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options)
  if (result.canceled) return []
  return Promise.all(result.filePaths.map(async filePath => ({ canceled: false, path: await grantFile(filePath) })))
}

async function pickFolder(sender: Electron.WebContents): Promise<LocalPathPickResult> {
  const parent = parentWindow(sender)
  const options: Electron.OpenDialogOptions = {
    title: '选择 PDF 文件夹',
    properties: ['openDirectory'],
  }
  const result = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options)
  if (!result.canceled && result.filePaths[0]) await grantFolder(result.filePaths[0])
  return { canceled: result.canceled || !result.filePaths[0], path: result.filePaths[0] ?? '' }
}

async function listPdfFiles(folder: string): Promise<string[]> {
  const result: string[] = []
  async function walk(current: string): Promise<void> {
    const entries = await fs.readdir(current, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name)
      if (entry.isDirectory()) await walk(fullPath)
      else if (
        entry.isFile() &&
        entry.name.toLowerCase().endsWith('.pdf') &&
        !entry.name.includes('_密文') &&
        !entry.name.includes('遮盖版')
      ) {
        result.push(fullPath)
      }
    }
  }
  await walk(folder)
  return result.sort((a, b) => a.localeCompare(b))
}

export function registerCiphertextIpc(): void {
  handle('ciphertext:pick-files', (event) => pickPdfFiles(event.sender))
  handle('ciphertext:pick-folder', (event) => pickFolder(event.sender))
  handle('ciphertext:list-pdfs', async (_event, folderPath: unknown) => {
    if (typeof folderPath !== 'string' || !path.isAbsolute(folderPath)) return []
    if (!await allowedFolder(folderPath)) return []
    const files = await listPdfFiles(folderPath)
    return Promise.all(files.map(grantFile))
  })
  handle('ciphertext:read-file', async (_event, filePath: unknown) => {
    if (typeof filePath !== 'string' || !await allowedFile(filePath)) throw new Error('文件路径不合法')
    return readCipherPdf(filePath)
  })
  handle('ciphertext:read-ocr-asset', async (_event, name: unknown) => {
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
  handle(
    'ciphertext:assemble',
    async (_event, sourcePath: unknown, pages: unknown, outputSuffix: unknown) => {
      if (typeof sourcePath !== 'string' || !await allowedFile(sourcePath)) {
        throw new Error('源文件路径不合法')
      }
      if (!Array.isArray(pages)) throw new Error('页面数据不合法')
      if (typeof outputSuffix !== 'string' || outputSuffix.length > 128 || pages.length > 10000) throw new Error('写出参数不合法')
      const result = await executeInWorker({ type: 'assemble', args: [
        sourcePath, pages as CiphertextAssemblePage[], outputSuffix,
      ] }, new AbortController().signal)
      await grantFile(result.outputPath)
      return result
    },
  )
  handle('ciphertext:show-in-folder', async (_event, targetPath: unknown) => {
    if (typeof targetPath !== 'string' || !targetPath) return
    shell.showItemInFolder(targetPath)
  })
}
