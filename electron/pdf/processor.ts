import { promises as fs } from 'node:fs'
import path from 'node:path'
import { commitPdf, type WriteGuard } from './commit.ts'
import {
  EncryptedPDFError,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFString,
  decodePDFRawStream,
} from 'pdf-lib'
import type { PdfCheck, PdfErrorCode, PdfRunResult } from '../../src/shared/types'

const WATERMARK_LAYER_RE = /watermark|水印|logo|confidential/i

export class PdfProcessError extends Error {
  readonly code: PdfErrorCode

  constructor(code: PdfErrorCode, message: string) {
    super(message)
    this.name = 'PdfProcessError'
    this.code = code
  }
}

function decodePdfText(value: unknown): string {
  if (value instanceof PDFString || value instanceof PDFHexString) {
    return value.decodeText()
  }
  return ''
}

export function findSignedFlag(doc: PDFDocument): boolean {
  if (hasSignatureObjects(doc)) return true
  const acroForm = doc.catalog.lookup(PDFName.of('AcroForm'))
  if (!(acroForm instanceof PDFDict)) return false
  const sigFlags = acroForm.get(PDFName.of('SigFlags'))
  if (!(sigFlags instanceof PDFNumber)) return false
  return (sigFlags.asNumber() & 1) === 1
}

function isSignatureField(entry: unknown): boolean {
  return entry instanceof PDFDict && entry.get(PDFName.of('FT'))?.toString() === '/Sig'
}

function isSignatureDictionary(entry: unknown): boolean {
  if (!(entry instanceof PDFDict)) return false
  const type = entry.get(PDFName.of('Type'))?.toString()
  if (type === '/Sig' || type === '/DocTimeStamp') return true
  return entry.has(PDFName.of('ByteRange')) && entry.has(PDFName.of('Contents'))
}

function hasSignatureObjects(doc: PDFDocument): boolean {
  for (const [, entry] of doc.context.enumerateIndirectObjects()) {
    if (isSignatureDictionary(entry)) return true
    if (entry instanceof PDFDict && entry.get(PDFName.of('FT'))?.toString() === '/Sig') {
      return true
    }
  }

  const acroForm = doc.catalog.lookup(PDFName.of('AcroForm'))
  if (acroForm instanceof PDFDict) {
    const fields = acroForm.lookup(PDFName.of('Fields'))
    if (fields instanceof PDFArray) {
      for (let i = 0; i < fields.size(); i += 1) {
        if (isSignatureField(doc.context.lookup(fields.get(i)))) return true
      }
    }
  }

  for (const page of doc.getPages()) {
    const annots = page.node.Annots()
    if (!annots) continue
    for (let i = 0; i < annots.size(); i += 1) {
      if (isSignatureField(doc.context.lookup(annots.get(i)))) return true
    }
  }

  return false
}

function removeSignatureFields(doc: PDFDocument, fields: PDFArray): number {
  let removed = 0
  for (let i = fields.size() - 1; i >= 0; i -= 1) {
    const field = doc.context.lookup(fields.get(i))
    if (!(field instanceof PDFDict)) continue

    if (isSignatureField(field)) {
      fields.remove(i)
      removed += 1
      continue
    }

    const kids = field.get(PDFName.of('Kids'))
    if (!(kids instanceof PDFArray)) continue
    removed += removeSignatureFields(doc, kids)
    if (kids.size() === 0) field.delete(PDFName.of('Kids'))
  }
  return removed
}

function removeSignatureDictionaries(doc: PDFDocument): void {
  const targets: PDFRef[] = []
  for (const [ref, entry] of doc.context.enumerateIndirectObjects()) {
    if (isSignatureDictionary(entry)) targets.push(ref)
  }
  for (const ref of targets) doc.context.delete(ref)
}

function applyDocumentTitle(doc: PDFDocument, inputPath: string): void {
  const title = path.basename(inputPath, path.extname(inputPath))
  doc.setTitle(title)
  if (doc.catalog.has(PDFName.of('Metadata'))) {
    doc.catalog.delete(PDFName.of('Metadata'))
  }
}

export function prepareDocumentForEditing(doc: PDFDocument, inputPath: string): void {
  stripSignatureObjects(doc)
  pruneBrokenAppearances(doc)
  applyDocumentTitle(doc, inputPath)
}

function xobjectNames(resources: unknown): string[] {
  if (!(resources instanceof PDFDict)) return []
  const xobjects = resources.get(PDFName.of('XObject'))
  if (!(xobjects instanceof PDFDict)) return []
  return xobjects.keys().map((key) => key.toString())
}

function appearanceDoNames(stream: PDFRawStream): string[] {
  const content = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1')
  return Array.from(content.matchAll(/\/([^\s/]+)\s+Do\b/g), (match) => `/${match[1]}`)
}

function pruneBrokenAppearances(doc: PDFDocument): void {
  for (const page of doc.getPages()) {
    const annots = page.node.Annots()
    if (!annots) continue
    for (let index = annots.size() - 1; index >= 0; index -= 1) {
      const annot = doc.context.lookup(annots.get(index))
      if (!(annot instanceof PDFDict)) continue
      const appearance = doc.context.lookup(annot.get(PDFName.of('AP')))
      if (!(appearance instanceof PDFDict)) continue
      const normal = doc.context.lookup(appearance.get(PDFName.of('N')))
      if (!(normal instanceof PDFRawStream)) continue

      if (!annot.has(PDFName.of('DR'))) {
        const resources = doc.context.lookup(
          normal.dict.get(PDFName.of('Resources')),
        )
        if (resources instanceof PDFDict) {
          const xobjects = resources.get(PDFName.of('XObject'))
          if (xobjects instanceof PDFDict) {
            annot.set(
              PDFName.of('DR'),
              doc.context.obj({ XObject: xobjects }),
            )
          }
        }
      }

      const required = appearanceDoNames(normal)
      if (!required.length) continue
      const available = new Set([
        ...xobjectNames(normal.dict.get(PDFName.of('Resources'))),
        ...xobjectNames(annot.get(PDFName.of('DR'))),
        ...xobjectNames(page.node.Resources()),
      ])
      const missing = required.filter((name) => !available.has(name))
      if (!missing.length) continue

      annot.delete(PDFName.of('AP'))
      if (annot.get(PDFName.of('Subtype'))?.toString() === '/Stamp') {
        annots.remove(index)
      }
    }
  }
}

function normalizeAnnotationRect(doc: PDFDocument, annot: PDFDict): void {
  const rect = doc.context.lookup(annot.get(PDFName.of('Rect')))
  if (!(rect instanceof PDFArray) || rect.size() !== 4) return

  const numbers = [rect.get(0), rect.get(1), rect.get(2), rect.get(3)].map((value) =>
    value instanceof PDFNumber ? value.asNumber() : Number.NaN,
  )
  if (numbers.some((value) => Number.isNaN(value))) return

  const [x0, y0, x1, y1] = numbers
  annot.set(PDFName.of('Rect'), doc.context.obj([Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]))
}

function stripSignatureObjects(doc: PDFDocument): void {
  const acroForm = doc.catalog.lookup(PDFName.of('AcroForm'))
  if (acroForm instanceof PDFDict) {
    if (acroForm.has(PDFName.of('SigFlags'))) {
      acroForm.delete(PDFName.of('SigFlags'))
    }

    const fields = acroForm.lookup(PDFName.of('Fields'))
    if (fields instanceof PDFArray) {
      removeSignatureFields(doc, fields)
      if (fields.size() === 0) {
        acroForm.delete(PDFName.of('Fields'))
        doc.catalog.delete(PDFName.of('AcroForm'))
      }
    }
  }

  for (const page of doc.getPages()) {
    const annots = page.node.Annots()
    if (!annots) continue
    for (let i = 0; i < annots.size(); i += 1) {
      const annot = doc.context.lookup(annots.get(i))
      if (!(annot instanceof PDFDict) || !isSignatureField(annot)) continue

      annot.delete(PDFName.of('FT'))
      annot.delete(PDFName.of('V'))
      annot.delete(PDFName.of('T'))
      annot.set(PDFName.of('Subtype'), PDFName.of('Stamp'))
      annot.set(PDFName.of('F'), PDFNumber.of(4))
      normalizeAnnotationRect(doc, annot)
    }
  }

  if (doc.catalog.has(PDFName.of('Perms'))) {
    doc.catalog.delete(PDFName.of('Perms'))
  }
  if (doc.catalog.has(PDFName.of('DSS'))) {
    doc.catalog.delete(PDFName.of('DSS'))
  }

  for (const [, entry] of doc.context.enumerateIndirectObjects()) {
    if (!(entry instanceof PDFDict)) continue
    if (entry.get(PDFName.of('FT'))?.toString() !== '/Sig') continue
    entry.delete(PDFName.of('FT'))
    entry.delete(PDFName.of('V'))
    entry.delete(PDFName.of('T'))
    entry.delete(PDFName.of('SigFlags'))
  }

  removeSignatureDictionaries(doc)
}

function removeWatermarkAnnotations(doc: PDFDocument): {
  removed: number
  pages: number[]
} {
  let removed = 0
  const pages: number[] = []

  doc.getPages().forEach((page, index) => {
    const annots = page.node.Annots()
    if (!annots) return

    let pageRemoved = 0
    for (let i = annots.size() - 1; i >= 0; i -= 1) {
      const annot = doc.context.lookup(annots.get(i))
      if (!(annot instanceof PDFDict)) continue
      const subtype = annot.get(PDFName.of('Subtype'))?.toString()
      if (subtype === '/Watermark') {
        annots.remove(i)
        pageRemoved += 1
      }
    }

    if (pageRemoved > 0) {
      removed += pageRemoved
      pages.push(index + 1)
    }
  })

  return { removed, pages }
}

function scanWatermarkAnnotations(doc: PDFDocument): {
  count: number
  pages: number[]
} {
  let count = 0
  const pages: number[] = []

  doc.getPages().forEach((page, index) => {
    const annots = page.node.Annots()
    if (!annots) return

    let pageCount = 0
    for (let i = 0; i < annots.size(); i += 1) {
      const annot = doc.context.lookup(annots.get(i))
      if (!(annot instanceof PDFDict)) continue
      if (annot.get(PDFName.of('Subtype'))?.toString() === '/Watermark') {
        pageCount += 1
      }
    }

    if (pageCount > 0) {
      count += pageCount
      pages.push(index + 1)
    }
  })

  return { count, pages }
}

function collectWatermarkLayers(doc: PDFDocument): {
  names: string[]
  refs: PDFRef[]
} {
  const ocProperties = doc.catalog.get(PDFName.of('OCProperties'))
  if (!(ocProperties instanceof PDFDict)) return { names: [], refs: [] }
  const ocgs = ocProperties.get(PDFName.of('OCGs'))
  if (!(ocgs instanceof PDFArray)) return { names: [], refs: [] }

  const names: string[] = []
  const refs: PDFRef[] = []

  for (let i = 0; i < ocgs.size(); i += 1) {
    const ref = ocgs.get(i)
    if (!(ref instanceof PDFRef)) continue

    const layer = doc.context.lookup(ref)
    if (!(layer instanceof PDFDict)) continue
    const name = decodePdfText(layer.get(PDFName.of('Name')))
    if (name && WATERMARK_LAYER_RE.test(name)) {
      names.push(name)
      refs.push(ref)
    }
  }

  return { names, refs }
}

function disableLayers(doc: PDFDocument, refs: PDFRef[]): void {
  if (refs.length === 0) return

  const context = doc.context
  const ocProperties = doc.catalog.get(PDFName.of('OCProperties'))
  if (!(ocProperties instanceof PDFDict)) return

  const existingConfig = ocProperties.get(PDFName.of('D'))
  let defaultConfig: PDFDict
  if (existingConfig instanceof PDFDict) {
    defaultConfig = existingConfig
  } else {
    defaultConfig = context.obj({})
    ocProperties.set(PDFName.of('D'), defaultConfig)
  }

  const refSet = new Set(refs.map((ref) => ref.toString()))

  const on = defaultConfig.get(PDFName.of('ON'))
  if (on instanceof PDFArray) {
    for (let i = on.size() - 1; i >= 0; i -= 1) {
      if (refSet.has(on.get(i).toString())) on.remove(i)
    }
  }

  const existingOff = defaultConfig.get(PDFName.of('OFF'))
  const off = existingOff instanceof PDFArray ? existingOff : PDFArray.withContext(context)
  for (const ref of refs) {
    let exists = false
    for (let i = 0; i < off.size(); i += 1) {
      if (off.get(i).toString() === ref.toString()) {
        exists = true
        break
      }
    }
    if (!exists) off.push(ref)
  }
  defaultConfig.set(PDFName.of('OFF'), off)
}

function enabledWatermarkLayers(doc: PDFDocument): string[] {
  const layers = collectWatermarkLayers(doc)
  if (layers.refs.length === 0) return []

  const offRefs = new Set<string>()
  const ocProperties = doc.catalog.get(PDFName.of('OCProperties'))
  if (ocProperties instanceof PDFDict) {
    const defaultConfig = ocProperties.get(PDFName.of('D'))
    if (defaultConfig instanceof PDFDict) {
      const off = defaultConfig.get(PDFName.of('OFF'))
      if (off instanceof PDFArray) {
        for (let i = 0; i < off.size(); i += 1) {
          offRefs.add(off.get(i).toString())
        }
      }
    }
  }

  return layers.refs
    .map((ref, index) => (offRefs.has(ref.toString()) ? null : layers.names[index]))
    .filter((name): name is string => Boolean(name))
}

async function pickOutputPath(outputDir: string, inputName: string): Promise<string> {
  const base = path.basename(inputName, path.extname(inputName))
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const suffix = attempt === 0 ? '' : `_${attempt}`
    const candidate = path.join(outputDir, `${base}_cleaned${suffix}.pdf`)
    try {
      await fs.access(candidate)
    } catch {
      return candidate
    }
  }
  throw new PdfProcessError('io', '输出目录中同名文件过多，无法生成新文件名')
}

export async function processPdfTo(
  inputPath: string,
  outputPath: string,
  guard?: WriteGuard,
): Promise<PdfRunResult & { backupPath?: string }> {
  const startedAt = Date.now()

  const { doc, signed } = await loadPdf(inputPath)
  if (signed && guard && !guard.allowSigned) throw new PdfProcessError('invalid', '签名信息已变化，请重新确认')
  prepareDocumentForEditing(doc, inputPath)

  const pageCount = doc.getPageCount()
  const detected = scanWatermarkAnnotations(doc)
  const annotations = removeWatermarkAnnotations(doc)
  const layers = collectWatermarkLayers(doc)
  disableLayers(doc, layers.refs)

  const saved = await doc.save({ useObjectStreams: false })
  let remainingAnnotations = 0
  let enabledLayers: string[] = []
  let outputSigned = false
  const backupPath = await commitPdf(inputPath, outputPath, saved, pageCount, check => {
    remainingAnnotations = scanWatermarkAnnotations(check).count
    enabledLayers = enabledWatermarkLayers(check)
    outputSigned = findSignedFlag(check)
    if (remainingAnnotations || enabledLayers.length || outputSigned) {
      throw new PdfProcessError('invalid', '输出校验失败，仍有注释水印、启用图层或签名字段，未写出')
    }
  }, guard)

  const checks: PdfCheck[] = [
    {
      id: 'signature',
      label: '数字签名',
      status: !signed ? 'info' : outputSigned ? 'error' : 'warn',
      detail: !signed
        ? '未检测到'
        : outputSigned
          ? '输出文件仍残留签名对象或签名字段，需要排查'
          : '源文件带数字签名；输出已删除签名字典、签名字段与权限标记，签章保留为普通可视图层，源签名失效',
    },
    {
      id: 'annotation',
      label: '注释型水印',
      status: detected.count > 0 ? 'ok' : 'info',
      detail:
        detected.count > 0
          ? `检测到 ${detected.count} 处（第 ${detected.pages.join('、')} 页），已全部移除`
          : '未检测到',
    },
    {
      id: 'ocg',
      label: '图层型水印',
      status: layers.names.length > 0 ? 'ok' : 'info',
      detail:
        layers.names.length > 0
          ? `检测到 ${layers.names.length} 个图层：${layers.names.join('、')}，已写入 OFF`
          : '未检测到',
    },
    {
      id: 'residual',
      label: '输出残留校验',
      status:
        remainingAnnotations === 0 && enabledLayers.length === 0 ? 'ok' : 'error',
      detail:
        remainingAnnotations === 0 && enabledLayers.length === 0
          ? '输出文件中已无注释型水印，目标图层均处于关闭状态'
          : `仍有 ${remainingAnnotations} 处注释水印、${enabledLayers.length} 个图层处于开启状态`,
    },
    {
      id: 'content',
      label: '文字 / 图片浮层水印',
      status: 'info',
      detail: '文字及图片浮层不在本次检测范围内，需人工确认',
    },
    {
      id: 'page',
      label: '页数校验',
      status: 'ok',
      detail: `输出与源文件一致，共 ${pageCount} 页`,
    },
  ]

  return {
    inputPath,
    outputPath,
    outputName: path.basename(outputPath),
    backupPath,
    pageCount,
    hasSignature: signed,
    outputHasSignature: outputSigned,
    detectedAnnotations: detected.count,
    detectedAnnotationPages: detected.pages,
    removedAnnotations: annotations.removed,
    removedAnnotationPages: annotations.pages,
    remainingAnnotations,
    detectedLayers: layers.names,
    disabledLayers: layers.names,
    enabledLayers,
    checks,
    durationMs: Date.now() - startedAt,
    outputBytes: saved.byteLength,
  }
}

export async function processPdf(
  inputPath: string,
  outputDir: string,
): Promise<PdfRunResult> {
  const outputPath = await pickOutputPath(outputDir, inputPath)
  return processPdfTo(inputPath, outputPath)
}

// Some pdf-lib builds return a plain Error for encrypted input.
export function isEncryptedPdf(error: unknown) {
  return error instanceof EncryptedPDFError || (error instanceof Error && error.message === new EncryptedPDFError().message)
}

async function loadPdf(inputPath: string): Promise<{
  doc: PDFDocument
  bytes: Uint8Array
  signed: boolean
}> {
  let bytes: Uint8Array
  try {
    bytes = await fs.readFile(inputPath)
  } catch (error) {
    throw new PdfProcessError('io', `读取 PDF 失败：${(error as Error).message}`)
  }

  let doc: PDFDocument
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false })
  } catch (error) {
    if (isEncryptedPdf(error)) {
      throw new PdfProcessError('encrypted', '该 PDF 已加密，当前版本不支持处理')
    }
    throw new PdfProcessError('invalid', 'PDF 已损坏或格式不受支持')
  }

  if (!doc.getPageCount()) throw new PdfProcessError('invalid', 'PDF 没有可读页面')
  return { doc, bytes, signed: findSignedFlag(doc) }
}

export async function inspectPdf(
  inputPath: string,
): Promise<{ pageCount: number; fileSize: number; hasSignature: boolean }> {
  const { doc, bytes, signed } = await loadPdf(inputPath)
  return {
    pageCount: doc.getPageCount(),
    fileSize: bytes.byteLength,
    hasSignature: signed,
  }
}
