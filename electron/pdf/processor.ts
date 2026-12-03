import { promises as fs } from 'node:fs'
import path from 'node:path'
import {
  EncryptedPDFError,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
} from 'pdf-lib'
import type { PdfErrorCode, PdfRunResult } from '../../src/shared/types'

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

function findSignedFlag(doc: PDFDocument): boolean {
  const acroForm = doc.catalog.get(PDFName.of('AcroForm'))
  if (!(acroForm instanceof PDFDict)) return false
  const sigFlags = acroForm.get(PDFName.of('SigFlags'))
  if (!(sigFlags instanceof PDFNumber)) return false
  return (sigFlags.asNumber() & 1) === 1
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

export async function processPdf(
  inputPath: string,
  outputDir: string,
): Promise<PdfRunResult> {
  const startedAt = Date.now()

  const { doc } = await loadPdf(inputPath)

  const pageCount = doc.getPageCount()
  const annotations = removeWatermarkAnnotations(doc)
  const layers = collectWatermarkLayers(doc)
  disableLayers(doc, layers.refs)

  if (annotations.removed === 0 && layers.refs.length === 0) {
    throw new PdfProcessError(
      'needs-review',
      '未发现注释型或图层型水印。文字 / 图片浮层水印需要人工确认，当前 demo 暂未实现该检测。',
    )
  }

  const outputPath = await pickOutputPath(outputDir, inputPath)
  const tempPath = `${outputPath}.${process.pid}.tmp`

  let saved: Uint8Array
  try {
    saved = await doc.save({ useObjectStreams: false })
    await fs.writeFile(tempPath, saved)
    const check = await PDFDocument.load(saved, {
      updateMetadata: false,
      ignoreEncryption: true,
    })
    if (check.getPageCount() !== pageCount) {
      throw new Error('输出页数与源文件不一致')
    }
    await fs.rename(tempPath, outputPath)
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => undefined)
    if (error instanceof PdfProcessError) throw error
    throw new PdfProcessError('io', `写出 PDF 失败：${(error as Error).message}`)
  }

  return {
    inputPath,
    outputPath,
    outputName: path.basename(outputPath),
    pageCount,
    removedAnnotations: annotations.removed,
    removedAnnotationPages: annotations.pages,
    disabledLayers: layers.names,
    durationMs: Date.now() - startedAt,
    outputBytes: saved.byteLength,
  }
}

async function loadPdf(inputPath: string): Promise<{
  doc: PDFDocument
  bytes: Uint8Array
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
    if (error instanceof EncryptedPDFError) {
      throw new PdfProcessError('encrypted', '该 PDF 已加密，当前版本不支持处理')
    }
    throw new PdfProcessError('invalid', `无法解析该 PDF：${(error as Error).message}`)
  }

  if (findSignedFlag(doc)) {
    throw new PdfProcessError('signed', '该 PDF 带有数字签名，处理后会破坏签名，已拒绝')
  }

  return { doc, bytes }
}

export async function inspectPdf(
  inputPath: string,
): Promise<{ pageCount: number; fileSize: number }> {
  const { doc, bytes } = await loadPdf(inputPath)
  return { pageCount: doc.getPageCount(), fileSize: bytes.byteLength }
}
