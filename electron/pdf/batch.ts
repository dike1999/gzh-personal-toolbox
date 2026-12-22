import path from 'node:path'
import { promises as fs } from 'node:fs'
import { sanitizeSuffix } from '../../src/shared/pdfOutput.ts'
import type {
  PdfBatchProgress, PdfBatchItem, PdfOutputOptions, WatermarkOptions, WatermarkItemResult,
} from '../../src/shared/types'
import { PdfProcessError, inspectPdf, processPdfTo } from './processor.ts'
import { fileVersion } from './commit.ts'
import { processWatermarkPdf } from './watermark.ts'

async function resolveOutputPath(
  inputPath: string,
  options: PdfOutputOptions,
): Promise<string> {
  if (options.outputMode === 'overwrite') return inputPath

  const suffix = sanitizeSuffix(options.suffix)
  if (!suffix) throw new PdfProcessError('invalid', '请填写输出后缀，例如 -已处理')

  const dir = options.outputDir?.trim() || path.dirname(inputPath)
  try {
    const stat = await fs.stat(dir)
    if (!stat.isDirectory()) throw new Error('not a directory')
  } catch {
    throw new PdfProcessError('io', '输出文件夹不存在，请重新选择')
  }
  const base = path.basename(inputPath, path.extname(inputPath))
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const tail = attempt === 0 ? '' : `_${attempt}`
    const candidate = path.join(dir, `${base}${suffix}${tail}.pdf`)
    try {
      await fs.access(candidate)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return candidate
    }
  }
  throw new PdfProcessError('io', '同名输出文件过多，无法生成新文件名')
}

interface BatchControl {
  signal: AbortSignal
  confirm: (overwrite: boolean, count: number, signed: string[]) =>
    Promise<{ approved: boolean; backup: boolean }>
  progress: (state: PdfBatchProgress) => void
}

type BatchItem = PdfBatchItem & WatermarkItemResult

function asFailure(inputPath: string, error: unknown): BatchItem {
  return {
    inputPath, inputName: path.basename(inputPath), ok: false,
    code: error instanceof PdfProcessError ? error.code : 'io',
    message: error instanceof PdfProcessError ? error.message : '文件读写失败，请检查目录权限和文件占用',
  }
}

export async function runPdfBatch(
  paths: string[], options: PdfOutputOptions | WatermarkOptions,
  { signal, confirm, progress }: BatchControl,
) {
  if (paths.some(file => !path.isAbsolute(file) || path.extname(file).toLowerCase() !== '.pdf') ||
      (options.outputDir && !path.isAbsolute(options.outputDir))) {
    throw new PdfProcessError('invalid', '文件或目录路径不合法')
  }
  const startedAt = Date.now()
  const files = [...new Set(paths.map(file => path.resolve(file)))]
  const total = files.length
  const inspected = new Map<string, { source: string; signed: boolean }>()
  const results = new Map<string, BatchItem>()
  const signed: string[] = []
  const overwrite = options.outputMode === 'overwrite'
  for (const [done, input] of files.entries()) {
    if (signal.aborted) break
    progress({ phase: 'inspect', done, total, currentName: path.basename(input) })
    try {
      const source = await fileVersion(input)
      const { hasSignature } = await inspectPdf(input)
      inspected.set(input, { source, signed: hasSignature })
      if (hasSignature) signed.push(path.basename(input))
    } catch (error) {
      results.set(input, asFailure(input, error))
    }
  }

  const decision = !signal.aborted && inspected.size && (overwrite || signed.length)
    ? await confirm(overwrite, inspected.size, signed)
    : { approved: true, backup: false }
  for (const [inputPath, entry] of inspected) {
    if (!decision.approved || signal.aborted) break
    const inputName = path.basename(inputPath)
    progress({ phase: 'write', done: results.size, total, currentName: inputName })
    try {
      if (await fileVersion(inputPath) !== entry.source) {
        throw new PdfProcessError('invalid', '文件在预检后发生变化，请重新处理')
      }
      const guard = { signal, backup: decision.backup, source: entry.source, allowSigned: entry.signed }
      const outputPath = await resolveOutputPath(inputPath, options)
      signal.throwIfAborted()
      const item = { inputName, inputPath, outputPath, ok: true, signed: entry.signed }
      if ('watermark' in options) {
        const result = await processWatermarkPdf(inputPath, outputPath, options, guard)
        results.set(inputPath, { ...item, ...result })
      } else {
        const result = await processPdfTo(inputPath, outputPath, guard)
        results.set(inputPath, { ...item, result, backupPath: result.backupPath })
      }
    } catch (error) {
      if (signal.aborted) break
      results.set(inputPath, asFailure(inputPath, error))
    }
  }
  const items: BatchItem[] = files.map(inputPath => results.get(inputPath) ?? {
    inputPath, inputName: path.basename(inputPath), ok: false, cancelled: true, message: '已取消',
  })
  const succeeded = items.filter(item => item.ok).length
  const cancelled = total - results.size
  progress({ phase: 'write', done: results.size, total, currentName: '' })
  return { total, succeeded, cancelled, failed: results.size - succeeded, items, durationMs: Date.now() - startedAt }
}
