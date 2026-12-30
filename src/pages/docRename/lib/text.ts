import type { DocConfig, DocContext, DocLine, FieldRule } from './types'
import type { DocRenameDocType } from '../../../shared/types'

const WINDOWS_RESERVED_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL', 'COM1', 'COM2', 'COM3', 'COM4', 'COM5',
  'COM6', 'COM7', 'COM8', 'COM9', 'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5',
  'LPT6', 'LPT7', 'LPT8', 'LPT9',
])

const RE_ILLEGAL_CHARS = /[<>:"/\\|?*]/g
const RE_RECEIPT_CODE = /([A-Z]{3}\s*\d{7})/
const RE_PURE_CHINESE = /^[\u4e00-\u9fff]+$/
const RE_CHINESE_RUN = /[\u4e00-\u9fff]+/g
const NAME_STOP_COLON_LABEL = /[\u4e00-\u9fa5A-Za-z0-9（）()]{1,12}[：:]/
const NAME_STOP_LABEL = /(?:产品名称|项目名称|英文名称|中文名称|注册证编号|注册证号|受理号|型号规格|规格型号|结构及组成|适用范围|生产地址|注册人名称|申请人名称|代理人名称|申请人|注册人|代理人|管理类别|分类编码|批准日期|有效期至|住所|联系电话|联系人|邮编|备注)/
const RE_CERT_PATTERNS = [
  /注册证编号[：:\s]*([\u4e00-\u9fa5]{4}\d{11})/,
  /注册证号[：:\s]*([\u4e00-\u9fa5]{4}\d{11})/,
  /([\u4e00-\u9fa5]{4}\d{11})/,
]

export function normalizeLineText(text: string | null | undefined): string {
  if (!text) return ''
  return text.replace(/\r/g, ' ').replace(/\n/g, ' ').replace(/\s+/g, ' ').trim()
}

export function cleanText(input: unknown, maxLength = 80): string {
  let text = String(input ?? '').trim()
  text = text.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ')
  text = text.replace(RE_ILLEGAL_CHARS, '_')
  text = text.replace(/[ .]+$/, '')
  if (!text) text = '未知'
  if (WINDOWS_RESERVED_NAMES.has(text.toUpperCase())) text = `_${text}`
  if (text.length > maxLength) text = text.slice(0, maxLength).replace(/[ .]+$/, '')
  return text || '未知'
}

export function buildSafeFilename(parts: Array<string | number | null>, ext = '.pdf', maxTotalLength = 180): string {
  const mapped = parts.filter((part) => part !== null && part !== undefined).map((part) => cleanText(part))
  let cleaned = mapped.filter((part, index) => index === 0 || part !== mapped[index - 1])
  if (!cleaned.length) cleaned = ['未命名']
  let baseName = cleaned.join('-')
  baseName = baseName.replace(/-{2,}/g, '-').replace(/^[- ]+|[- ]+$/g, '')
  if (!baseName) baseName = '未命名'
  if (WINDOWS_RESERVED_NAMES.has(baseName.toUpperCase())) baseName = `_${baseName}`
  const maxBaseLength = maxTotalLength - ext.length
  if (baseName.length > maxBaseLength) baseName = baseName.slice(0, maxBaseLength).replace(/[ .]+$/, '')
  return `${baseName || '未命名'}${ext}`
}

export function extractChineseOnly(text: string | null | undefined): string {
  if (!text) return ''
  const chinese = text.match(RE_CHINESE_RUN)
  return chinese ? chinese.join('') : text
}

export function extractChineseOnlyStrict(text: string | null | undefined): string | null {
  if (!text) return null
  const chinese = text.match(RE_CHINESE_RUN)
  return chinese ? chinese.join('') : null
}

export function normalizePureChineseName(text: string | null | undefined): string | null {
  if (!text) return null
  const normalized = String(text).trim().replace(/\s+/g, '')
  return normalized && RE_PURE_CHINESE.test(normalized) ? normalized : null
}

export function sameLengthCharDiffCount(a: string | null, b: string | null): number | null {
  const left = normalizePureChineseName(a)
  const right = normalizePureChineseName(b)
  if (!left || !right || left.length !== right.length) return null
  let diff = 0
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) diff += 1
  }
  return diff
}

function iterPureChineseWindows(text: string | null, targetLength: number): string[] {
  if (!text || targetLength <= 0) return []
  const seen = new Set<string>()
  const output: string[] = []
  const push = (value: string) => {
    if (!seen.has(value)) {
      seen.add(value)
      output.push(value)
    }
  }
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    for (const segment of line.match(RE_CHINESE_RUN) ?? []) {
      const normalized = normalizePureChineseName(segment)
      if (!normalized || normalized.length < targetLength) continue
      if (normalized.length === targetLength) {
        push(normalized)
      } else {
        for (let index = 0; index <= normalized.length - targetLength; index += 1) {
          push(normalized.slice(index, index + targetLength))
        }
      }
    }
  }
  for (const segment of text.match(RE_CHINESE_RUN) ?? []) {
    const normalized = normalizePureChineseName(segment)
    if (!normalized || normalized.length < targetLength) continue
    if (normalized.length === targetLength) {
      push(normalized)
    } else {
      for (let index = 0; index <= normalized.length - targetLength; index += 1) {
        push(normalized.slice(index, index + targetLength))
      }
    }
  }
  return output
}

function findBestSimilarPureChineseInSources(
  ocrValue: string,
  textSources: Array<[string, string]>,
  fieldLabel: string,
  maxDiff = 1,
  log: (message: string) => void,
): string | null {
  const normalized = normalizePureChineseName(ocrValue)
  if (!normalized) return null
  for (const [sourceName, sourceText] of textSources) {
    for (const window of iterPureChineseWindows(sourceText, normalized.length)) {
      if (window === normalized) continue
      const diff = sameLengthCharDiffCount(normalized, window)
      if (diff !== null && diff <= maxDiff) {
        log(`${fieldLabel} OCR 结果疑似错字，使用${sourceName}结果覆盖: OCR=${normalized} -> TEXT=${window} 差异字数=${diff}`)
        return window
      }
    }
  }
  return null
}

export function correctOcrNameByText(
  ocrValue: string | null,
  textCandidates: string[],
  fieldLabel: string,
  textSources: Array<[string, string]> = [],
  maxDiff = 1,
  log: (message: string) => void = () => undefined,
): string | null {
  const normalized = normalizePureChineseName(ocrValue)
  if (!normalized) return null
  if (normalized.length < 4) return normalized
  const cleanedCandidates: string[] = []
  for (const candidate of textCandidates) {
    const value = normalizePureChineseName(candidate)
    if (value && !cleanedCandidates.includes(value)) cleanedCandidates.push(value)
  }
  for (const candidate of cleanedCandidates) {
    const diff = sameLengthCharDiffCount(normalized, candidate)
    if (diff !== null && diff >= 1 && diff <= maxDiff) {
      log(`${fieldLabel} OCR 结果疑似错字，使用字段文本结果覆盖: OCR=${normalized} -> TEXT=${candidate} 差异字数=${diff}`)
      return candidate
    }
  }
  if (textSources.length) {
    const match = findBestSimilarPureChineseInSources(
      normalized,
      textSources,
      fieldLabel,
      maxDiff,
      log,
    )
    if (match) return match
  }
  return normalized
}

export function isNameLabelOnly(value: string): boolean {
  const stripped = value.replace(/(?:产品名称|项目名称|英文名称|中文名称|名称|中文|英文|原文|产品|项目)/g, '')
  return stripped.length === 0
}

export function trimNameCapture(raw: string, keyword = '产品名称'): string {
  let text = raw.replace(/^[\s：:]+/, '').trim()
  if (!text) return ''
  if (text.startsWith(keyword) && text.length > keyword.length + 1) {
    text = text.slice(keyword.length).replace(/^[：:\s]+/, '').trim()
  }
  if (!text) return ''
  const colon = NAME_STOP_COLON_LABEL.exec(text)
  if (colon) text = text.slice(0, colon.index).trim()
  const label = NAME_STOP_LABEL.exec(text)
  if (label) text = text.slice(0, label.index).trim()
  if (!text) return ''
  const compact = text.replace(/\s+/g, '')
  if (compact.length >= 4 && compact.length % 2 === 0) {
    const half = compact.slice(0, compact.length / 2)
    if (half === compact.slice(compact.length / 2)) return half
  }
  return text
}

export function cleanExtractedChineseName(value: string | null | undefined): string | null {
  if (!value) return null
  let name = String(value).replace(/\s+/g, '').trim()
  if (!name || isNameLabelOnly(name)) return null
  name = name.replace(/^(?:产品名称|项目名称)/, '')
  if (!name || isNameLabelOnly(name)) return null
  const repeatedLabel = /(?:产品名称|项目名称|英文名称|中文名称)/.exec(name)
  if (repeatedLabel && repeatedLabel.index >= 1) {
    name = name.slice(0, repeatedLabel.index)
  }
  if (name.length >= 4 && name.length % 2 === 0) {
    const half = name.slice(0, name.length / 2)
    if (half === name.slice(name.length / 2)) name = half
  }
  if (!name || isNameLabelOnly(name)) return null
  return name
}

export function extractProductNameFromText(text: string | null, keyword = '产品名称'): string | null {
  if (!text) return null
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const patterns = [
    new RegExp(`${escaped}[：:\\s]*([^\\n\\r]{2,100})`, 'g'),
    new RegExp(`${escaped}\\s*\\n\\s*([^\\n\\r]{2,100})`, 'g'),
  ]
  for (const pattern of patterns) {
    let match = pattern.exec(text)
    while (match) {
      const candidate = trimNameCapture(match[1], keyword)
      const chinese = extractChineseOnlyStrict(candidate)
      if (candidate && chinese && !isNameLabelOnly(chinese)) return candidate
      match = pattern.exec(text)
    }
  }
  return null
}

export function extractProjectName(text: string | null): string | null {
  if (!text) return null
  const pattern = /项目名称[：:\s]*([^\n]{1,100})/g
  let match = pattern.exec(text)
  while (match) {
    const candidate = trimNameCapture(match[1], '项目名称')
    const chinese = extractChineseOnlyStrict(candidate)
    if (candidate && chinese && !isNameLabelOnly(chinese)) return candidate
    match = pattern.exec(text)
  }
  return null
}

export function collectNameCorrectionCandidates(
  sources: Array<[string, string]>,
  mode: 'product' | 'project' = 'product',
  keyword = '产品名称',
  log: (message: string) => void = () => undefined,
): string[] {
  const candidates: string[] = []
  for (const [sourceName, sourceText] of sources) {
    if (!sourceText) continue
    const rawName = mode === 'product'
      ? extractProductNameFromText(sourceText, keyword)
      : extractProjectName(sourceText)
    let candidate = mode === 'product'
      ? extractChineseOnlyStrict(rawName)
      : rawName ? extractChineseOnly(rawName).trim() : null
    candidate = normalizePureChineseName(cleanExtractedChineseName(candidate))
    if (candidate && !candidates.includes(candidate)) {
      candidates.push(candidate)
      const label = mode === 'product' ? '产品名称' : '项目名称'
      log(`${sourceName} 中找到${label}字段纠错候选: ${candidate}`)
    }
  }
  return candidates
}

export function buildSources(
  normalText: string | null,
  deepText: string | null,
  ocrText: string | null,
): Array<[string, string]> {
  const sources: Array<[string, string]> = []
  const seen = new Set<string>()
  for (const [name, text] of [
    ['普通提取', normalText],
    ['深度提取', deepText],
    ['OCR识别', ocrText],
  ] as Array<[string, string | null]>) {
    if (!text) continue
    const stripped = text.trim()
    if (!stripped || seen.has(stripped)) continue
    seen.add(stripped)
    sources.push([name, stripped])
  }
  return sources
}

function pickFirstValid(
  sources: Array<[string, string]>,
  func: (text: string) => string | null,
  postProcess?: (value: string | null) => string | null,
  fieldName?: string,
  log: (message: string) => void = () => undefined,
): string | null {
  for (const [sourceName, sourceText] of sources) {
    try {
      let value = func(sourceText)
      if (postProcess) value = postProcess(value)
      if (value) {
        if (fieldName) log(`${fieldName} 命中来源: ${sourceName} -> ${value}`)
        return value
      }
    } catch (error) {
      log(`${fieldName ?? '字段'} 提取失败: ${(error as Error).message}`)
    }
  }
  return null
}

function extractManyFromSources(
  sources: Array<[string, string]>,
  rules: Record<string, FieldRule>,
  applyDefaults: boolean,
  log: (message: string) => void,
): Record<string, string> {
  const results: Record<string, string> = {}
  for (const [fieldKey, rule] of Object.entries(rules)) {
    let value: string | null = null
    for (const extractor of rule.extractors) {
      value = pickFirstValid(sources, extractor, rule.postProcess, rule.label, log)
      if (value) break
    }
    if (value) {
      results[fieldKey] = value
    } else if (applyDefaults) {
      results[fieldKey] = rule.default
    }
  }
  return results
}

export function topNonEmptyLines(text: string | null, limit = 3): string[] {
  if (!text) return []
  const lines: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const value = line.replace(/\s+/g, '').trim()
    if (value) lines.push(value)
  }
  return lines.slice(0, limit)
}

export function detectDocumentType(text: string | null): DocRenameDocType {
  const content = text ?? ''
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, '').trim())
    .filter(Boolean)
  const titleLines = lines.slice(0, 3)
  const titleText = titleLines.join('')
  const hasReceipt = titleText.includes('受理通知书')
  const hasPayment = titleText.includes('缴费通知书')
  const hasAcceptanceCorrection =
    titleText.includes('申请材料补正通知书') || titleText.includes('受理补正通知书')
  const hasReviewNotice =
    titleText.includes('医疗器械补正资料通知') || titleText.includes('审评补正通知书')
  const hasChange = [
    '医疗器械变更注册（备案）文件',
    '医疗器械变更注册(备案)文件',
    '变更注册（备案）文件',
    '变更注册(备案)文件',
  ].some((keyword) => titleText.includes(keyword))
  const hasCertificate =
    titleText.includes('中华人民共和国医疗器械注册证') || titleText.includes('医疗器械注册证')
  const hasPreReviewRecord = titleText.includes('预审查意见记录表')
  const hasTechCompare = [
    '技术要求变更对比表',
    '技术要求对比表',
    '技术要求变化对比表',
    '产品变更对比表',
    '变更对比表',
    '对比表',
  ].some((keyword) => titleText.includes(keyword))
  const hasTechRequirement = titleText.includes('技术要求')

  if (hasReceipt) return '受理通知书'
  if (hasPayment) return '缴费通知书'
  if (hasAcceptanceCorrection) return '受理补正通知书'
  if (hasReviewNotice) return '审评补正通知书'
  if (hasChange) return '变更批件'
  if (hasCertificate) return '注册证'
  if (hasPreReviewRecord) return '预审查意见记录表'
  if (hasTechCompare) return '技术要求变更对比表'
  if (hasTechRequirement) return '技术要求'
  return '未知'
}

const DOC_TYPE_PRIORITY: DocRenameDocType[] = [
  '受理通知书',
  '缴费通知书',
  '受理补正通知书',
  '审评补正通知书',
  '变更批件',
  '注册证',
  '预审查意见记录表',
  '技术要求变更对比表',
  '技术要求',
]

export function detectDocumentTypeFromMultipleSources(
  normalText: string | null,
  deepText: string | null,
  ocrText: string | null,
  log: (message: string) => void,
): DocRenameDocType {
  const sourceResults: Array<{ name: string; docType: DocRenameDocType; topLines: string[] }> = []
  for (const [sourceName, text] of [
    ['普通提取', normalText],
    ['深度提取', deepText],
    ['OCR识别', ocrText],
  ] as Array<[string, string | null]>) {
    const topLines = topNonEmptyLines(text, 3)
    if (!topLines.length) continue
    log(`${sourceName} 标题前3行: ${topLines.join(' | ')}`)
    const docType = detectDocumentType(topLines.join('\n'))
    log(`${sourceName} 文件类型判断结果: ${docType}`)
    sourceResults.push({ name: sourceName, docType, topLines })
  }
  if (!sourceResults.length) {
    log('三种来源均未提取到可用于判型的标题前3行')
    return '未知'
  }
  const detectedTypes: string[] = sourceResults
    .map((item) => item.docType)
    .filter((type) => type !== '未知' && type !== '冲突')
  for (const target of DOC_TYPE_PRIORITY) {
    if (detectedTypes.includes(target)) {
      const matched = sourceResults.filter((item) => item.docType === target).map((item) => item.name)
      log(`多来源综合判定结果: ${target}，命中来源: ${matched.join(', ')}`)
      return target
    }
  }
  return '未知'
}

export function extractReceiptNumber(text: string | null): string | null {
  if (!text) return null
  for (const pattern of [
    /受理号[：:\s]*([A-Z]{3}\d{7})/,
    /受理号[：:\s]*([A-Z]{3}\s*\d{7})/,
    /([A-Z]{3}\d{7})/,
  ]) {
    const match = pattern.exec(text)
    if (match) return match[1].replace(/\s+/g, '').trim()
  }
  return null
}

function extractReceiptCodeFromRow(text: string | null): string | null {
  if (!text) return null
  const match = RE_RECEIPT_CODE.exec(text)
  return match ? match[1].replace(/\s+/g, '') : null
}

export function extractCertificateNumber(text: string | null): string | null {
  if (!text) return null
  for (const pattern of RE_CERT_PATTERNS) {
    const match = pattern.exec(text)
    if (match) return match[1].trim()
  }
  return null
}

function extractAllCertificateNumbers(text: string | null): string[] {
  if (!text) return []
  const matches = text.match(/[\u4e00-\u9fa5]{4}\d{11}/g) ?? []
  return Array.from(new Set(matches))
}

function isCertTitleLine(text: string | null, docType: string | null): boolean {
  const compact = (text ?? '').replace(/\s+/g, '')
  if (!compact) return false
  const titles = docType === '注册证'
    ? ['中华人民共和国医疗器械注册证', '医疗器械注册证']
    : docType === '变更批件'
      ? [
          '中华人民共和国医疗器械变更注册（备案）文件',
          '中华人民共和国医疗器械变更注册(备案)文件',
          '医疗器械变更注册（备案）文件',
          '医疗器械变更注册(备案)文件',
        ]
      : []
  return titles.some((title) => compact.includes(title))
}

async function extractCertificateNumberNearestTitle(ctx: DocContext): Promise<string | null> {
  const { docType, pdf, bundle, log } = ctx
  const pageLimit = docType === '未知' || docType === '冲突' ? 2 : 1
  const maxPages = pdf ? Math.min(pdf.numPages, pageLimit) : 0
  for (let pageNumber = 1; pageNumber <= maxPages; pageNumber += 1) {
    const page = await ctx.getPageData(pageNumber)
    const title = page.lines
      .filter((line) => isCertTitleLine(line.text, docType))
      .sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)[0]
    if (!title) continue
    const labeled: Array<{ line: DocLine; cert: string; dy: number }> = []
    const normal: Array<{ line: DocLine; cert: string; dy: number }> = []
    for (const line of page.lines) {
      const numbers = extractAllCertificateNumbers(line.text)
      if (!numbers.length) continue
      const dy = line.centerY - title.centerY
      if (dy < -5 || dy > 260) continue
      const compact = line.text.replace(/\s+/g, '')
      const hasLabel = compact.includes('注册证编号') || compact.includes('注册证号')
      for (const cert of numbers) {
        const item = { line, cert, dy }
        if (hasLabel) labeled.push(item)
        else normal.push(item)
      }
    }
    const pool = labeled.length ? labeled : normal
    if (pool.length) {
      pool.sort((a, b) => a.dy - b.dy || a.line.y0 - b.line.y0)
      const best = pool[0]
      log(`${docType} PDF文本层就近注册证号命中: ${best.cert} | 标题行=${title.text} | 候选行=${best.line.text}`)
      return best.cert
    }
  }

  if (bundle.useOcr && pdf) {
    const ocrPages = await ctx.getOcrPages(pageLimit)
    for (let pageIndex = 0; pageIndex < ocrPages.length; pageIndex += 1) {
      const lines = ocrPages[pageIndex].lines
      const title = lines.find((line) => isCertTitleLine(line.text, docType))
      if (!title) continue
      const labeled: Array<{ line: DocLine; cert: string; dy: number }> = []
      const normal: Array<{ line: DocLine; cert: string; dy: number }> = []
      for (const line of lines) {
        const numbers = extractAllCertificateNumbers(normalizeLineText(line.text))
        if (!numbers.length) continue
        const dy = line.centerY - title.centerY
        if (dy < -5 || dy > 260) continue
        const compact = line.text.replace(/\s+/g, '')
        const hasLabel = compact.includes('注册证编号') || compact.includes('注册证号')
        for (const cert of numbers) {
          const item = { line, cert, dy }
          if (hasLabel) labeled.push(item)
          else normal.push(item)
        }
      }
      const pool = labeled.length ? labeled : normal
      if (pool.length) {
        pool.sort((a, b) => a.dy - b.dy || a.line.x0 - b.line.x0)
        log(`${docType} OCR就近注册证号命中: ${pool[0].cert} | 第 ${pageIndex + 1} 页`)
        return pool[0].cert
      }
    }
  }

  const sources = buildSources(bundle.normalText, bundle.deepText, bundle.ocrText)
  return pickFirstValid(sources, extractCertificateNumber, undefined, `${docType} 注册证号`, log)
}

function repairProductNamePrefix(text: string | null): string | null {
  if (!text) return text
  const name = String(text).trim().replace(/\s+/g, '')
  if (name.startsWith('次性使用') && !name.startsWith('一次性使用')) return `一${name}`
  if (name.startsWith('次性') && !name.startsWith('一次性')) return `一${name}`
  return name
}

function pickChineseCandidate(
  candidates: DocLine[],
  anchorY: number,
  log: (message: string) => void,
): string | null {
  if (!candidates.length) return null
  candidates.sort((a, b) => {
    const aHas = /[\u4e00-\u9fff]/.test(a.text) ? 0 : 1
    const bHas = /[\u4e00-\u9fff]/.test(b.text) ? 0 : 1
    return aHas - bHas || Math.abs(a.centerY - anchorY) - Math.abs(b.centerY - anchorY) || a.x0 - b.x0
  })
  for (const candidate of candidates) {
    const chinese = cleanExtractedChineseName(extractChineseOnlyStrict(candidate.text))
    if (chinese) {
      const repaired = repairProductNamePrefix(chinese)
      log(`候选命中中文: ${repaired}`)
      return repaired
    }
  }
  return null
}

async function extractProductNameByPdfCoords(
  ctx: DocContext,
  keyword: string,
): Promise<string | null> {
  const { pdf, docType, log } = ctx
  if (!pdf) return null
  const pageLimit = docType === '未知' || docType === '冲突' ? 2 : 1
  const maxPages = Math.min(pdf.numPages, pageLimit)
  for (let pageNumber = 1; pageNumber <= maxPages; pageNumber += 1) {
    const page = await ctx.getPageData(pageNumber)
    const keywordLine = page.lines.find((line) => line.text.includes(keyword))
    if (!keywordLine) continue
    const anchorY = keywordLine.centerY
    const others = page.lines.filter((line) => line !== keywordLine)
    const upperRight = others.filter(
      (line) => line.centerY >= anchorY - 35 && line.centerY <= anchorY + 5 && line.x0 > keywordLine.x1 - 10,
    )
    const rightSameRow = others.filter(
      (line) => line.centerY >= anchorY - 10 && line.centerY <= anchorY + 15 && line.x0 > keywordLine.x1 - 10,
    )
    const upperResult = pickChineseCandidate(upperRight, anchorY, log)
    if (upperResult) {
      log(`${docType} ${keyword} PDF 坐标右上方命中中文，第 ${pageNumber} 页: ${upperResult}`)
      return upperResult
    }
    const rightResult = pickChineseCandidate(rightSameRow, anchorY, log)
    if (rightResult) {
      log(`${docType} ${keyword} PDF 坐标右侧命中中文，第 ${pageNumber} 页: ${rightResult}`)
      return rightResult
    }
  }
  if (ctx.bundle.normalText) {
    const raw = extractProductNameFromText(ctx.bundle.normalText, keyword)
    const chinese = cleanExtractedChineseName(extractChineseOnlyStrict(raw))
    if (chinese) {
      const repaired = repairProductNamePrefix(chinese)
      log(`${docType} ${keyword} 正则兜底命中中文: ${repaired}`)
      return repaired
    }
  }
  return null
}

export async function extractProductNameCertificate(
  ctx: DocContext,
  keyword = '产品名称',
): Promise<string | null> {
  const { bundle, docType, log } = ctx
  const textSources = buildSources(bundle.normalText, bundle.deepText, null)
  const correctionCandidates = collectNameCorrectionCandidates(textSources, 'product', keyword, log)
  const pageLimit = docType === '未知' || docType === '冲突' ? 2 : 1

  for (const [sourceName, sourceText] of textSources) {
    const rawName = extractProductNameFromText(sourceText, keyword)
    const chinese = cleanExtractedChineseName(extractChineseOnlyStrict(rawName))
    if (chinese) {
      const repaired = repairProductNamePrefix(chinese)
      log(`${docType} ${keyword} 文本层命中中文: ${sourceName} -> ${repaired}`)
      return repaired
    }
  }

  const pdfName = await extractProductNameByPdfCoords(ctx, keyword)
  const chinesePdfName = repairProductNamePrefix(cleanExtractedChineseName(extractChineseOnlyStrict(pdfName)))
  if (chinesePdfName) return chinesePdfName

  if (!bundle.useOcr) return null
  const sources = buildSources(bundle.normalText, bundle.deepText, bundle.ocrText)
  for (const [sourceName, sourceText] of sources) {
    const rawName = extractProductNameFromText(sourceText, keyword)
    const chinese = cleanExtractedChineseName(extractChineseOnlyStrict(rawName))
    if (!chinese) continue
    let finalName = repairProductNamePrefix(chinese)
    if (sourceName === 'OCR识别') {
      finalName = repairProductNamePrefix(
        cleanExtractedChineseName(
          correctOcrNameByText(finalName, correctionCandidates, `${docType} ${keyword}`, textSources, 1, log),
        ),
      )
    }
    if (finalName) {
      log(`${docType} ${keyword} 命中文中: ${sourceName} -> ${finalName}`)
      return finalName
    }
  }

  const ocrPages = await ctx.getOcrPages(pageLimit)
  for (let pageIndex = 0; pageIndex < ocrPages.length; pageIndex += 1) {
    const lines = ocrPages[pageIndex].lines
    const keywordLine = lines.find((line) => line.text.includes(keyword))
    if (!keywordLine) continue
    const anchorY = keywordLine.centerY
    const others = lines.filter((line) => line !== keywordLine)
    const upper = others
      .filter((line) => line.centerY >= anchorY - 35 && line.centerY <= anchorY + 5 && line.x0 > keywordLine.x1 - 10)
      .sort((a, b) => a.centerY - b.centerY || a.x0 - b.x0)
    const sameRow = others
      .filter((line) => line.centerY >= anchorY - 10 && line.centerY <= anchorY + 15 && line.x0 > keywordLine.x1 - 10)
      .sort((a, b) => a.centerY - b.centerY || a.x0 - b.x0)
    for (const candidate of [...upper, ...sameRow]) {
      const chinese = cleanExtractedChineseName(extractChineseOnlyStrict(candidate.text))
      if (!chinese) continue
      let finalName = repairProductNamePrefix(chinese)
      finalName = repairProductNamePrefix(
        cleanExtractedChineseName(
          correctOcrNameByText(finalName, correctionCandidates, `${docType} ${keyword}`, textSources, 1, log),
        ),
      )
      if (finalName) {
        log(`${docType} ${keyword} OCR 空间定位命中中文，第 ${pageIndex + 1} 页: ${finalName}`)
        return finalName
      }
    }
  }
  return null
}

async function extractReceiptNumberReview(ctx: DocContext): Promise<string | null> {
  const { pdf, bundle, log } = ctx
  if (pdf) {
    const maxPages = Math.min(pdf.numPages, 1)
    for (let pageNumber = 1; pageNumber <= maxPages; pageNumber += 1) {
      const page = await ctx.getPageData(pageNumber)
      for (const row of page.rows) {
        if (row.replace(/\s+/g, '').includes('受理号')) {
          const code = extractReceiptCodeFromRow(row)
          if (code) {
            log(`PDF 行坐标找到受理号: ${code}`)
            return code
          }
        }
      }
    }
  }

  const sources = buildSources(bundle.normalText, bundle.deepText, null)
  const unique = findUniqueReceiptNumber(sources, log)
  if (unique) return unique
  const fallback = sources.map(([, text]) => text).join('\n')
  const direct = extractReceiptNumber(fallback)
  if (direct) return direct

  if (!bundle.useOcr) return null
  const ocrPages = await ctx.getOcrPages(2)
  for (const page of ocrPages) {
    const code = findReceiptInSameRow(page.lines, '受理号')
    if (code) {
      log(`OCR 坐标找到受理号: ${code}`)
      return code
    }
  }
  const allSources = buildSources(bundle.normalText, bundle.deepText, bundle.ocrText)
  const ocrUnique = findUniqueReceiptNumber(allSources, log)
  if (ocrUnique) return ocrUnique
  return extractReceiptNumber(allSources.map(([, text]) => text).join('\n'))
}

function findUniqueReceiptNumber(
  sources: Array<[string, string]>,
  log: (message: string) => void,
): string | null {
  const codes: string[] = []
  for (const [sourceName, text] of sources) {
    if (!text) continue
    const matches = Array.from(text.matchAll(/([A-Z]{3}\s*\d{7})/g)).map((match) =>
      match[1].replace(/\s+/g, ''),
    )
    if (matches.length) log(`${sourceName} 中找到受理号候选: ${matches.join(', ')}`)
    codes.push(...matches)
  }
  const unique = Array.from(new Set(codes))
  if (unique.length === 1) {
    log(`全文唯一受理号: ${unique[0]}`)
    return unique[0]
  }
  return null
}

function findReceiptInSameRow(lines: DocLine[], keyword: string): string | null {
  const keywordLine = lines.find((line) => line.text.includes(keyword))
  if (!keywordLine) return null
  const candidates = lines
    .filter((line) => line !== keywordLine)
    .filter((line) => Math.abs(line.centerY - keywordLine.centerY) < 15 && line.x0 > keywordLine.x1)
    .sort((a, b) => a.x0 - b.x0)
  for (const line of candidates) {
    const code = extractReceiptCodeFromRow(line.text)
    if (code) return code
  }
  return extractReceiptCodeFromRow(candidates.map((line) => line.text).join(' '))
}

export function extractVerifyCodeFromFilename(fileName: string): string | null {
  const base = fileName.replace(/\.[^.]+$/, '').trim()
  if (!base) return null
  return base.length >= 13 ? base.slice(0, 13) : base
}

async function extractProjectNameAcceptanceCorrection(ctx: DocContext): Promise<string | null> {
  const { bundle, docType, log } = ctx
  const textSources = buildSources(bundle.normalText, bundle.deepText, null)
  const candidates = collectNameCorrectionCandidates(textSources, 'project', '产品名称', log)
  for (const [sourceName, sourceText] of textSources) {
    const name = extractProjectName(sourceText)
    if (!name) continue
    const chinese = cleanExtractedChineseName(extractChineseOnly(name))
    if (chinese) {
      log(`${docType} 项目名称文本层命中: ${sourceName} -> ${chinese}`)
      return chinese
    }
  }
  if (!bundle.useOcr) return null
  const sources = buildSources(bundle.normalText, bundle.deepText, bundle.ocrText)
  for (const [sourceName, sourceText] of sources) {
    const name = extractProjectName(sourceText)
    if (!name) continue
    const chinese = cleanExtractedChineseName(extractChineseOnly(name))
    if (!chinese) continue
    let finalName: string | null = chinese
    if (sourceName === 'OCR识别') {
      finalName = cleanExtractedChineseName(
        correctOcrNameByText(chinese, candidates, `${docType} 项目名称`, textSources, 1, log),
      )
    }
    if (finalName) {
      log(`${docType} 项目名称来源: ${sourceName} -> ${finalName}`)
      return finalName
    }
  }
  return null
}

function normalizeCompareText(text: string | null): string {
  if (!text) return ''
  return text.replace(/\r/g, '').replace(/\n/g, '').replace(/[ \u3000]/g, '').trim()
}

async function detectCorrectedTitle(
  ctx: DocContext,
  baseTitle: '变更批件' | '注册证',
): Promise<string> {
  const { bundle, log } = ctx
  const check = (text: string | null) => normalizeCompareText(text).includes('予以废止')
  for (const source of buildSources(bundle.normalText, bundle.deepText, null)) {
    if (check(source[1])) {
      log(`${baseTitle}命中纠错后关键词: ${source[0]}`)
      return `（纠错后）${baseTitle}`
    }
  }
  if (bundle.useOcr) {
    for (const source of buildSources(bundle.normalText, bundle.deepText, bundle.ocrText)) {
      if (check(source[1])) {
        log(`${baseTitle}命中纠错后关键词: ${source[0]}`)
        return `（纠错后）${baseTitle}`
      }
    }
  }
  return baseTitle
}

export async function runConfigExtraction(
  ctx: DocContext,
  config: DocConfig,
): Promise<{ newName: string; results: Record<string, string>; hasMissingNameFields: boolean }> {
  const results: Record<string, string> = {}
  const missingFields = new Set<string>()
  const recordField = (key: string, value: string | null | undefined, fallback: string) => {
    if (!value?.trim() || value === '未知' || (value === fallback && fallback.startsWith('未知'))) {
      missingFields.add(key)
    }
    results[key] = value || fallback
  }
  if (config.sourceFields) {
    const baseSources = buildSources(ctx.bundle.normalText, ctx.bundle.deepText, null)
    const partial = extractManyFromSources(baseSources, config.sourceFields, false, ctx.log)
    const missing = Object.fromEntries(
      Object.entries(config.sourceFields).filter(([key]) => !partial[key]),
    )
    if (Object.keys(missing).length && ctx.bundle.useOcr) {
      const ocrSources = buildSources(ctx.bundle.normalText, ctx.bundle.deepText, ctx.bundle.ocrText)
      const ocrPartial = extractManyFromSources(ocrSources, missing, false, ctx.log)
      if (ocrPartial.project_name) {
        const candidates = collectNameCorrectionCandidates(baseSources, 'project', '产品名称', ctx.log)
        ocrPartial.project_name =
          correctOcrNameByText(ocrPartial.project_name, candidates, `${ctx.docType} 项目名称`, baseSources, 1, ctx.log) ?? ''
      }
      for (const [key, value] of Object.entries(ocrPartial)) {
        if (value) partial[key] = value
      }
    }
    for (const [key, rule] of Object.entries(config.sourceFields)) {
      recordField(key, partial[key], rule.default)
    }
  }

  for (const [field, handler] of Object.entries(config.customFields ?? {})) {
    const value = await handler()
    recordField(field, value, config.defaults[field] || '未知')
  }

  for (const [label, key] of config.logFields) {
    ctx.log(`${label}: ${results[key] || '未找到'}`)
  }

  const parts = config.filenameParts.map((item) => (item in results ? results[item] : item))
  const ext = ctx.fileName.toLowerCase().endsWith('.docx') ? '.docx' : '.pdf'
  return {
    newName: buildSafeFilename(parts, ext),
    results,
    hasMissingNameFields: config.filenameParts.some(field => missingFields.has(field)),
  }
}

export {
  detectCorrectedTitle,
  extractCertificateNumberNearestTitle,
  extractProjectNameAcceptanceCorrection,
  extractReceiptNumberReview,
  extractManyFromSources,
  pickFirstValid,
}
