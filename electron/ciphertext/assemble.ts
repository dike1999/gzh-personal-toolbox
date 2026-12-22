import { promises as fs } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { PDFDocument } from 'pdf-lib'
import type { CiphertextAssemblePage, CiphertextAssembleResult } from '../../src/shared/types'

export async function readCipherPdf(sourcePath: string): Promise<Uint8Array> {
  if (!path.isAbsolute(sourcePath) || path.extname(sourcePath).toLowerCase() !== '.pdf') {
    throw new Error('请选择 PDF 文件')
  }
  const file = path.normalize(sourcePath)
  if (!(await fs.lstat(file)).isFile()) throw new Error('请选择常规 PDF 文件')
  const bytes = await fs.readFile(file)
  if (!bytes.subarray(0, 1024).includes('%PDF-')) throw new Error('无效的 PDF 文件')
  return new Uint8Array(bytes)
}

// 同目录硬链接原子发布完整临时文件，不覆盖并发任务或其他应用创建的同名文件。
async function publish(sourcePath: string, suffix: string, bytes: Uint8Array) {
  const { dir, name, ext } = path.parse(path.normalize(sourcePath))
  const clean = suffix.replace(/[\\/:*?"<>|]/g, '').trim() || '-遮盖版'
  const temporary = path.join(dir, '.' + randomUUID() + '.tmp')
  const handle = await fs.open(temporary, 'wx', 0o600)
  try {
    try {
      await handle.writeFile(bytes)
      await handle.sync()
    } finally {
      await handle.close()
    }
    for (let index = 0; index < 1000; index += 1) {
      const candidate = path.join(dir, name + clean + (index ? '_' + index : '') + ext)
      try {
        await fs.link(temporary, candidate)
        return candidate
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code === 'EEXIST') continue
        if (code === 'EPERM' || code === 'ENOTSUP' || code === 'ENOSYS') {
          // exFAT 等卷不支持硬链接。使用唯一文件名并在同一目录原子重命名。
          const unique = path.join(dir, name + clean + '_' + randomUUID() + ext)
          await fs.rename(temporary, unique)
          return unique
        }
        throw new Error('无法写出，请检查磁盘空间和目录权限')
      }
    }
    throw new Error('同名文件过多，请修改输出后缀')
  } finally {
    await fs.unlink(temporary).catch(() => undefined)
  }
}

export async function assembleCiphertextPdf(
  sourcePath: string,
  pages: CiphertextAssemblePage[],
  outputSuffix: string,
): Promise<CiphertextAssembleResult> {
  if (!pages.length) throw new Error('没有遮盖页，已停止写出')
  const sourceBytes = await readCipherPdf(sourcePath)
  const sourceDoc = await PDFDocument.load(sourceBytes, { updateMetadata: false })
  const outputDoc = await PDFDocument.create()
  const updates = new Map<number, CiphertextAssemblePage>()
  for (const page of pages) {
    if (!page || !Number.isInteger(page.index) || page.index < 0 ||
      page.index >= sourceDoc.getPageCount() || updates.has(page.index)) {
      throw new Error('页面序号不合法')
    }
    if (!(page.jpeg instanceof Uint8Array) || !page.jpeg.length) {
      throw new Error(`第 ${page.index + 1} 页图片数据为空`)
    }
    if (![page.width, page.height].every(value => Number.isFinite(value) && value > 0)) {
      throw new Error('遮盖页尺寸不合法')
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

  const bytes = await outputDoc.save()
  const verified = await PDFDocument.load(bytes, { updateMetadata: false })
  if (verified.getPageCount() !== pageCount) throw new Error('输出页数与源文件不一致')
  const outputPath = await publish(sourcePath, outputSuffix, bytes)
  return { outputPath, pageCount }
}
