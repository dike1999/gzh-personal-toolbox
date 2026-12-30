import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { DocRenameDocType, DocRenameFileInfo, DocRenameResult, RenameItemResult } from '../../../shared/types'
import type { DocContext, DocLine, ReferenceMeta, SourceBundle } from './types'
import { buildDocConfigs } from './configs'
import { detectDocumentType, detectDocumentTypeFromMultipleSources, runConfigExtraction } from './text'
import { extractDocxText, loadPdfDocument, ocrPdfPages, readPageData } from './pdf'
import { analyzePdfQr } from './qr'
import type { OcrPage, PageData } from './types'

export class ProcessingCanceled extends Error {
  constructor() {
    super('已终止')
    this.name = 'ProcessingCanceled'
  }
}

export type ProcessingStage =
  | 'read'
  | 'extract'
  | 'detect'
  | 'fields'
  | 'qr'
  | 'rename'

export const ERROR_CATEGORY = {
  OCR_INIT: 'OCR初始化失败',
  PDF_OPEN: 'PDF打开失败',
  WORD_OPEN: 'Word打开失败',
  PAGE_READ: '页面读取失败',
  FIELD_EXTRACT: '字段提取失败',
  FILE_RENAME: '文件重命名失败',
  UNKNOWN: '未知错误',
} as const

const PAGE_LIMITS: Record<string, number> = {
  受理通知书: 1,
  缴费通知书: 1,
  审评补正通知书: 1,
  受理补正通知书: 1,
  注册证: 1,
  变更批件: 1,
  技术要求变更对比表: 1,
  技术要求: 1,
  预审查意见记录表: 1,
  未知: 2,
  冲突: 2,
}

const CERT_FILE_RE = /^(?<prefix>.+)-(?<date>\d{8})-(?<cert>[\u4e00-\u9fa5]{4}\d{11})-(?<product>.+)\.pdf$/i

function normalizeReferencePrefix(prefix: string): number {
  switch (prefix.trim()) {
    case '（纠错后）变更批件':
      return 0
    case '变更批件':
      return 1
    case '（纠错后）注册证':
      return 2
    case '注册证':
      return 3
    default:
      return 9
  }
}

export function parseCertFilename(filename: string): ReferenceMeta | null {
  const match = CERT_FILE_RE.exec(filename)
  if (!match?.groups) return null
  return {
    filename,
    baseName: filename.replace(/\.pdf$/i, ''),
    prefix: match.groups.prefix.trim(),
    dateStr: match.groups.date.trim(),
    certNo: match.groups.cert.trim(),
    productName: match.groups.product.trim(),
  }
}

export function findReferenceMetas(
  filePath: string,
  initialFiles: DocRenameFileInfo[],
  renamedNames: string[],
): ReferenceMeta[] {
  const parent = filePath.slice(0, Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\')))
  const candidates: ReferenceMeta[] = []
  const push = (name: string, dir: string) => {
    if (name === basename(filePath)) return
    if (dir !== parent) return
    const meta = parseCertFilename(name)
    if (meta) candidates.push(meta)
  }
  for (const file of initialFiles) {
    if (file.path === filePath) continue
    push(file.name, file.path.slice(0, Math.max(file.path.lastIndexOf('/'), file.path.lastIndexOf('\\'))))
  }
  for (const name of renamedNames) push(name, parent)
  candidates.sort((a, b) => {
    const diff = normalizeReferencePrefix(a.prefix) - normalizeReferencePrefix(b.prefix)
    return diff !== 0 ? diff : a.filename.localeCompare(b.filename)
  })
  return candidates
}

function timestamp(): string {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(
    now.getHours(),
  )}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}

function basename(filePath: string): string {
  const index = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'))
  return index >= 0 ? filePath.slice(index + 1) : filePath
}

function emptyResult(
  file: DocRenameFileInfo,
  overrides: Partial<DocRenameResult> = {},
): DocRenameResult {
  const results = {
    originalFilename: file.name,
    docType: '未知' as DocRenameDocType,
    idValue: '',
    nameValue: '',
    dateValue: '',
    newFilename: '',
    success: false,
    failureReason: '',
    errorCategory: '',
    qrCheckResult: '未检查',
    qrCheckReason: '',
    processedAt: timestamp(),
    ...overrides,
  }
  return results
}

function valuesFrom(fields: Record<string, string>): Pick<DocRenameResult, 'idValue' | 'nameValue' | 'dateValue'> {
  return {
    idValue: fields.receipt_no || fields.verify_code || fields.cert_no || '',
    nameValue: fields.product_name || fields.project_name || '',
    dateValue: fields.date_str || '',
  }
}

interface ProcessOptions {
  checkQr: boolean
  qrTargetText: string
  useOcr: boolean
  initialFiles: DocRenameFileInfo[]
  renamedNames: string[]
  log: (message: string) => void
  shouldStop?: () => boolean
  onMove?: (move: RenameItemResult) => void
  onStage?: (stage: ProcessingStage) => void
}

function ensureActive(options: ProcessOptions): void {
  if (options.shouldStop?.()) throw new ProcessingCanceled()
}

export async function processSingleFile(
  file: DocRenameFileInfo,
  options: ProcessOptions,
): Promise<DocRenameResult> {
  ensureActive(options)
  const ext = file.name.toLowerCase().slice(file.name.lastIndexOf('.'))
  if (ext === '.docx') {
    return processWordFile(file, options)
  }
  if (ext !== '.pdf') {
    return emptyResult(file, {
      failureReason: `不支持的文件类型: ${ext}`,
      errorCategory: ERROR_CATEGORY.FIELD_EXTRACT,
    })
  }
  return processPdfFile(file, options)
}

async function processWordFile(
  file: DocRenameFileInfo,
  options: ProcessOptions,
): Promise<DocRenameResult> {
  const { log } = options
  try {
    ensureActive(options)
    options.onStage?.('read')
    log('')
    log(`处理文件: ${file.name}`)
    const data = await window.docRenameApi.readFile(file.path)
    if (!data) throw new Error('无法读取文件内容')
    const text = await extractDocxText(data)
    options.onStage?.('extract')
    ensureActive(options)
    const docType = detectDocumentType(text)
    options.onStage?.('detect')
    log(`识别类型: ${docType}`)
    if (docType !== '预审查意见记录表') {
      const reason = 'Word 文件类型不是预审查意见记录表，跳过处理'
      log(reason)
      return emptyResult(file, {
        docType,
        failureReason: reason,
        errorCategory: ERROR_CATEGORY.FIELD_EXTRACT,
      })
    }
    const match = /受理号[：:\s]*([A-Z]{3}\d{7})/.exec(text) ?? /([A-Z]{3}\d{7})/.exec(text)
    const receiptNo = match ? match[1] : '未知受理号'
    log(`受理号: ${receiptNo}`)
    const newName = `${receiptNo.replace(/[<>:"/\\|?*]/g, '_')}预审查意见记录表.docx`
    ensureActive(options)
    options.onStage?.('rename')
    const renamed = await window.docRenameApi.rename([{ from: file.path, toName: newName }])
    const item = renamed.items[0]
    if (!item?.ok) {
      return emptyResult(file, {
        docType,
        newFilename: item?.to ?? newName,
        failureReason: item?.message ?? '重命名失败',
        errorCategory: ERROR_CATEGORY.FILE_RENAME,
      })
    }
    if (item.from !== item.to) options.onMove?.(item)
    log(`重命名成功: ${item.finalName}`)
    return emptyResult(file, {
      docType,
      idValue: receiptNo,
      newFilename: item.finalName ?? newName,
      success: true,
    })
  } catch (error) {
    if (options.shouldStop?.() || error instanceof ProcessingCanceled) throw new ProcessingCanceled()
    return emptyResult(file, {
      failureReason: (error as Error).message,
      errorCategory: ERROR_CATEGORY.WORD_OPEN,
    })
  }
}

async function processPdfFile(
  file: DocRenameFileInfo,
  options: ProcessOptions,
): Promise<DocRenameResult> {
  const { log, useOcr, checkQr, qrTargetText } = options
  let pdf: PDFDocumentProxy | null = null
  let detectedType: DocRenameDocType = '未知'
  try {
    log('')
    log(`处理文件: ${file.name}`)
    ensureActive(options)
    options.onStage?.('read')
    const data = await window.docRenameApi.readFile(file.path)
    ensureActive(options)
    if (!data) throw new Error('无法读取文件内容')
    const pdfDocument = await loadPdfDocument(data)
    pdf = pdfDocument
    options.onStage?.('extract')
    ensureActive(options)

    const pageCache = new Map<number, PageData>()
    const ocrCache = new Map<number, OcrPage[]>()
    const getPageData = async (pageNumber: number): Promise<PageData> => {
      const cached = pageCache.get(pageNumber)
      if (cached) return cached
      const page = await readPageData(pdfDocument, pageNumber)
      pageCache.set(pageNumber, page)
      return page
    }
    const getOcrPages = async (maxPages = 2): Promise<OcrPage[]> => {
      if (!useOcr) return []
      const pageCount = Math.min(pdfDocument.numPages, maxPages)
      const cached = ocrCache.get(pageCount)
      if (cached) return cached
      try {
        const pages = await ocrPdfPages(pdfDocument, pageCount, log, options.shouldStop)
        ocrCache.set(pageCount, pages)
        return pages
      } catch (error) {
        if (options.shouldStop?.() || error instanceof ProcessingCanceled) {
          throw new ProcessingCanceled()
        }
        log(`[WARN] OCR 不可用，使用普通文本模式: ${(error as Error).message}`)
        ocrCache.set(pageCount, [])
        return []
      }
    }

    const firstPage = await getPageData(1)
    let referenceMetas: ReferenceMeta[] | undefined
    const extractNaming = async (withOcr: boolean) => {
      ensureActive(options)
      const firstOcrText = withOcr ? (await getOcrPages(1))[0]?.text ?? null : null
      ensureActive(options)
      const docType = detectDocumentTypeFromMultipleSources(firstPage.text, firstPage.text, firstOcrText, log)
      detectedType = docType
      options.onStage?.('detect')
      log(`识别类型: ${docType}`)
      if (docType === '未知' || docType === '冲突') {
        const reason = docType === '冲突' ? '文档类型冲突，跳过处理' : '未知文档类型，跳过处理'
        return { ok: false, docType, reason, needsOcr: true } as const
      }

      const pageLimit = Math.min(pdfDocument.numPages, PAGE_LIMITS[docType] ?? 2)
      const normalParts: string[] = []
      for (let pageNumber = 1; pageNumber <= pageLimit; pageNumber += 1) {
        ensureActive(options)
        const page = await getPageData(pageNumber)
        if (page.text) normalParts.push(page.text)
      }
      const normalText = normalParts.join('\n').trim() || null
      const bundle: SourceBundle = {
        normalText,
        deepText: normalText,
        ocrText: null,
        useNormal: true,
        useDeep: true,
        useOcr: false,
      }
      const ctx: DocContext = {
        filePath: file.path,
        fileName: file.name,
        docType,
        pdf: pdfDocument,
        bundle,
        getPageData,
        getOcrPages,
        getReference: () => {
          referenceMetas ??= findReferenceMetas(file.path, options.initialFiles, options.renamedNames)
          return referenceMetas[0] ?? null
        },
        log,
      }
      const config = buildDocConfigs(ctx)[docType]
      if (!config) {
        return { ok: false, docType, reason: '未支持的文档类型，跳过处理', needsOcr: false } as const
      }
      bundle.useNormal = config.useNormal
      bundle.useDeep = config.useDeep
      bundle.useOcr = withOcr && config.useOcr
      if (bundle.useOcr) {
        const pages = await getOcrPages(pageLimit)
        bundle.ocrText = pages.map((page) => page.text).filter(Boolean).join('\n').trim() || null
      }

      ensureActive(options)
      options.onStage?.('fields')
      const extracted = await runConfigExtraction(ctx, config)
      return { ok: true, docType, ...extracted, needsOcr: config.useOcr && extracted.hasMissingNameFields } as const
    }

    let naming = await extractNaming(false)
    if (useOcr && naming.needsOcr) {
      log('文本层不足以完成命名，尝试 OCR 补识别')
      naming = await extractNaming(true)
    }
    const { docType } = naming
    if (!naming.ok) {
      log(naming.reason)
      return emptyResult(file, {
        docType,
        failureReason: naming.reason,
        errorCategory: ERROR_CATEGORY.FIELD_EXTRACT,
      })
    }

    let { newName } = naming
    const { results } = naming
    let qrCheckResult = '未检查'
    let qrCheckReason = ''
    if (checkQr && (docType === '注册证' || docType === '变更批件')) {
      options.onStage?.('qr')
      const qr = await analyzePdfQr(pdf, qrTargetText || '没有符合条件', options.shouldStop)
      const statusMap: Record<string, string> = {
        命中: '【QR无效】',
        未命中: '【QR有效】',
        需复核: '【QR识别错误】',
      }
      qrCheckResult = statusMap[qr.status] ?? '【QR识别错误】'
      qrCheckReason = qr.reason
      log(`二维码检查结果: ${qrCheckResult}；${qrCheckReason}`)
      if (qr.status === '命中' || qr.status === '需复核') {
        newName = `${qrCheckResult}${newName.replace(/\.[^.]+$/, '')}${newName.slice(newName.lastIndexOf('.'))}`
      }
    }

    ensureActive(options)
    options.onStage?.('rename')
    const renamed = await window.docRenameApi.rename([{ from: file.path, toName: newName }])
    const item = renamed.items[0]
    if (!item?.ok) {
      return emptyResult(file, {
        docType,
        newFilename: newName,
        qrCheckResult,
        qrCheckReason,
        failureReason: item?.message ?? '重命名失败',
        errorCategory: ERROR_CATEGORY.FILE_RENAME,
        ...valuesFrom(results),
      })
    }
    if (item.from !== item.to) options.onMove?.(item)
    log(`重命名成功: ${item.finalName}`)
    return emptyResult(file, {
      docType,
      newFilename: item.finalName ?? newName,
      qrCheckResult,
      qrCheckReason,
      success: true,
      ...valuesFrom(results),
    })
  } catch (error) {
    if (error instanceof ProcessingCanceled) throw error
    if (options.shouldStop?.() && (error as Error).message === '已终止') {
      throw new ProcessingCanceled()
    }
    const message = (error as Error).message
    const category = message.includes('同文件夹中未找到可参考')
      ? ERROR_CATEGORY.FIELD_EXTRACT
      : /pdf|invalid/i.test(message)
        ? ERROR_CATEGORY.PDF_OPEN
        : message.includes('页面')
          ? ERROR_CATEGORY.PAGE_READ
          : ERROR_CATEGORY.UNKNOWN
    return emptyResult(file, {
      docType: detectedType,
      failureReason: message,
      errorCategory: category,
    })
  } finally {
    if (pdf) {
      try {
        await pdf.destroy()
      } catch {
        // ignore
      }
    }
  }
}

export function basenameOf(filePath: string): string {
  return basename(filePath)
}

export function linesToText(lines: DocLine[]): string {
  return lines.map((line) => line.text).join('\n')
}
