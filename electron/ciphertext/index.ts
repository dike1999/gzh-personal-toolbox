import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { PDFDocument } from 'pdf-lib'
import type {
  CiphertextAssemblePage,
  CiphertextAssembleResult,
  LocalPathPickResult,
} from '../../src/shared/types'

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
  return result.filePaths.map((filePath) => ({ canceled: false, path: filePath }))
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
  return { canceled: result.canceled || !result.filePaths[0], path: result.filePaths[0] ?? '' }
}

async function uniqueOutputPath(sourcePath: string, suffix: string): Promise<string> {
  const dir = path.dirname(sourcePath)
  const ext = path.extname(sourcePath)
  const base = path.basename(sourcePath, ext)
  const safeSuffix = suffix.replace(/[\\/:*?"<>|]/g, '').trim() || '-遮盖版'
  let candidate = path.join(dir, `${base}${safeSuffix}${ext}`)
  for (let index = 1; index < 1000; index += 1) {
    try {
      await fs.access(candidate)
    } catch {
      return candidate
    }
    candidate = path.join(dir, `${base}${safeSuffix}_${index}${ext}`)
  }
  return candidate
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

export async function assembleCiphertextPdf(
  sourcePath: string,
  pages: CiphertextAssemblePage[],
  outputSuffix: string,
): Promise<CiphertextAssembleResult> {
  const sourceBytes = await fs.readFile(sourcePath)
  const sourceDoc = await PDFDocument.load(sourceBytes, { updateMetadata: false })
  const outputDoc = await PDFDocument.create()
  const updates = new Map<number, CiphertextAssemblePage>()
  for (const page of pages) {
    if (!Number.isInteger(page.index) || page.index < 0) {
      throw new Error('页面序号不合法')
    }
    if (!(page.jpeg instanceof Uint8Array) || !page.jpeg.length) {
      throw new Error(`第 ${page.index + 1} 页图片数据为空`)
    }
    updates.set(page.index, page)
  }

  const pageCount = sourceDoc.getPageCount()
  for (let index = 0; index < pageCount; index += 1) {
    const update = updates.get(index)
    if (!update) {
      const [copied] = await outputDoc.copyPages(sourceDoc, [index])
      outputDoc.addPage(copied)
      continue
    }
    const image = await outputDoc.embedJpg(update.jpeg)
    const page = outputDoc.addPage([update.width, update.height])
    page.drawImage(image, {
      x: 0,
      y: 0,
      width: update.width,
      height: update.height,
    })
  }

  const outputPath = await uniqueOutputPath(sourcePath, outputSuffix)
  const bytes = await outputDoc.save()
  await fs.writeFile(outputPath, bytes)
  return { outputPath, pageCount }
}

export function registerCiphertextIpc(): void {
  ipcMain.handle('ciphertext:pick-files', (event) => pickPdfFiles(event.sender))
  ipcMain.handle('ciphertext:pick-folder', (event) => pickFolder(event.sender))
  ipcMain.handle('ciphertext:list-pdfs', async (_event, folderPath: unknown) => {
    if (typeof folderPath !== 'string' || !folderPath) return []
    return listPdfFiles(folderPath)
  })
  ipcMain.handle('ciphertext:read-file', async (_event, filePath: unknown) => {
    if (typeof filePath !== 'string' || !filePath) throw new Error('文件路径不合法')
    const bytes = await fs.readFile(filePath)
    return new Uint8Array(bytes)
  })
  ipcMain.handle('ciphertext:read-ocr-asset', async (_event, name: unknown) => {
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
  ipcMain.handle(
    'ciphertext:assemble',
    async (_event, sourcePath: unknown, pages: unknown, outputSuffix: unknown) => {
      if (typeof sourcePath !== 'string' || !sourcePath) {
        throw new Error('源文件路径不合法')
      }
      if (!Array.isArray(pages)) throw new Error('页面数据不合法')
      return assembleCiphertextPdf(
        sourcePath,
        pages as CiphertextAssemblePage[],
        typeof outputSuffix === 'string' ? outputSuffix : '-遮盖版',
      )
    },
  )
  ipcMain.handle('ciphertext:show-in-folder', async (_event, targetPath: unknown) => {
    if (typeof targetPath !== 'string' || !targetPath) return
    shell.showItemInFolder(targetPath)
  })
}
