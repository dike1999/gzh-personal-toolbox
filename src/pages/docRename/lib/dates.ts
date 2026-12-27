import type { DocContext, DocLine } from './types'
import { buildSources } from './text.ts'

interface DateInfo {
  date: string
  position: number
  source?: string
}

interface FormattedDate {
  original: string
  formatted: string
  position: number
  source: string
}

const CHINESE_NUM: Record<string, number> = {
  〇: 0, 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
}

function parseChineseNumber(value: string | null): number | null {
  if (!value) return null
  if (value.length === 1) return CHINESE_NUM[value] ?? null
  if (value.startsWith('十')) return 10 + (CHINESE_NUM[value[1]] ?? 0)
  if (value.length === 2 && value[1] === '十') return 10 * (CHINESE_NUM[value[0]] ?? 0)
  if (value.length >= 2 && value[value.length - 2] === '十') {
    const tens = value[0] === '十' ? 1 : CHINESE_NUM[value[0]] ?? 0
    const units = value[value.length - 1] === '十' ? 0 : CHINESE_NUM[value[value.length - 1]] ?? 0
    return 10 * tens + units
  }
  let result = ''
  for (const char of value) {
    if (char in CHINESE_NUM) result += String(CHINESE_NUM[char])
  }
  return result ? Number(result) : null
}

function chineseYearToArabic(value: string): string | null {
  const map: Record<string, string> = {
    零: '0', 〇: '0', 一: '1', 二: '2', 三: '3', 四: '4', 五: '5', 六: '6', 七: '7', 八: '8', 九: '9',
  }
  let result = ''
  for (const char of value) {
    if (char in map) result += map[char]
  }
  return result.length === 4 ? result : null
}

function buildValidDate(
  yearValue: number,
  monthValue: number,
  dayValue: number,
  yearRange?: [number, number],
): string | null {
  if (!Number.isFinite(yearValue) || !Number.isFinite(monthValue) || !Number.isFinite(dayValue)) {
    return null
  }
  if (yearRange && (yearValue < yearRange[0] || yearValue > yearRange[1])) return null
  const date = new Date(yearValue, monthValue - 1, dayValue)
  if (
    date.getFullYear() !== yearValue ||
    date.getMonth() !== monthValue - 1 ||
    date.getDate() !== dayValue
  ) {
    return null
  }
  return `${String(yearValue).padStart(4, '0')}${String(monthValue).padStart(2, '0')}${String(
    dayValue,
  ).padStart(2, '0')}`
}

export function chineseDateToArabic(value: string | null): string | null {
  if (!value) return null
  const yearMatch = /([〇零一二三四五六七八九]{4})年/.exec(value)
  const monthMatch = /([〇一二三四五六七八九十]{1,3})月/.exec(value)
  const dayMatch = /([〇一二三四五六七八九十]{1,3})日/.exec(value)
  if (!yearMatch || !monthMatch || !dayMatch) return null
  const year = chineseYearToArabic(yearMatch[1])
  const month = parseChineseNumber(monthMatch[1])
  const day = parseChineseNumber(dayMatch[1])
  if (!year || !month || !day) return null
  return buildValidDate(Number(year), month, day)
}

function normalizeIncompleteYear(value: string | null): string | null {
  if (!value) return null
  const year = value.trim()
  if (!/^\d+$/.test(year)) return null
  if (year.length === 2) return `20${year}`
  if (year.length === 3) return `2${year}`
  if (year.length === 4) return year
  return null
}

export function formatDateEnhanced(value: string | null): string | null {
  if (!value) return null
  const text = value.replace(/[ \n]/g, '')
  let match = /(\d{2,4})年(\d{1,2})月(\d{1,2})日/.exec(text)
  if (match) {
    const year = normalizeIncompleteYear(match[1])
    if (year) return buildValidDate(Number(year), Number(match[2]), Number(match[3]))
  }
  match = /(\d{2,4})-(\d{1,2})-(\d{1,2})/.exec(text)
  if (match) {
    const year = normalizeIncompleteYear(match[1])
    if (year) return buildValidDate(Number(year), Number(match[2]), Number(match[3]))
  }
  match = /(\d{2,4})\/(\d{1,2})\/(\d{1,2})/.exec(text)
  if (match) {
    const year = normalizeIncompleteYear(match[1])
    if (year) return buildValidDate(Number(year), Number(match[2]), Number(match[3]))
  }
  match = /(\d{1,2})月(\d{1,2})日\s*(\d{2,4})年/.exec(text)
  if (match) {
    const year = normalizeIncompleteYear(match[3])
    if (year) return buildValidDate(Number(year), Number(match[1]), Number(match[2]))
  }
  const chinese = chineseDateToArabic(text)
  if (chinese) return chinese
  match = /(\d{2,4})[年\-/]?\s*(\d{1,2})[月\-/]?\s*(\d{1,2})日?/.exec(text)
  if (match) {
    const year = normalizeIncompleteYear(match[1])
    if (year) {
      return buildValidDate(Number(year), Number(match[2]), Number(match[3]), [2020, 2035])
    }
  }
  return null
}

export function findAllDates(text: string | null, loose = false): DateInfo[] {
  if (!text) return []
  const patterns = [
    /(\d{2,4}年\d{1,2}月\d{1,2}日)/g,
    /(\d{2,4}-\d{1,2}-\d{1,2})/g,
    /(\d{2,4}\/\d{1,2}\/\d{1,2})/g,
    /([〇一二三四五六七八九十零]{4,5}年[〇一二三四五六七八九十零]{1,2}月[〇一二三四五六七八九十零]{1,2}日)/g,
    /(\d{1,2}月\d{1,2}日\s*\d{2,4}年)/g,
  ]
  if (loose) {
    patterns.push(
      /(\d{2,4})\s*[年\-/. ]\s*(\d{1,2})\s*[月\-/. ]\s*(\d{1,2})\s*日?/g,
      /(\d{1,2})[月\-.](\d{1,2})[日\-.]?\s*(\d{2,4})/g,
      /(\d{1,2})\.(\d{1,2})\.(\d{2,4})/g,
      /([〇一二三四五六七八九十零]+年[〇一二三四五六七八九十零]+月[〇一二三四五六七八九十零]+日)/g,
    )
  }
  const all: DateInfo[] = []
  const seen = new Set<string>()
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const date = match[0]
      const position = match.index ?? 0
      const key = `${position}:${date}`
      if (seen.has(key)) continue
      seen.add(key)
      all.push({ date, position })
    }
  }
  return all
}

function buildFormattedDates(sourceName: string, dates: DateInfo[]): FormattedDate[] {
  const output: FormattedDate[] = []
  const seen = new Set<string>()
  for (const item of dates) {
    const formatted = formatDateEnhanced(item.date)
    if (!formatted) continue
    const key = `${formatted}:${item.position}`
    if (seen.has(key)) continue
    seen.add(key)
    output.push({ original: item.date, formatted, position: item.position, source: sourceName })
  }
  return output
}

function extractChineseDate(text: string | null): string | null {
  if (!text) return null
  const match = /([零〇一二三四五六七八九十]{4,5})\s*年\s*([零〇一二三四五六七八九十]{1,3})\s*月\s*([零〇一二三四五六七八九十]{1,3})\s*日/.exec(
    text,
  )
  if (!match) return null
  const year = chineseYearToArabic(match[1])
  const month = parseChineseNumber(match[2])
  const day = parseChineseNumber(match[3])
  if (!year || !month || !day) return null
  return buildValidDate(Number(year), month, day)
}

function extractPartialChineseDate(text: string | null): string | null {
  if (!text) return null
  const parts: string[] = []
  if (/[零〇一二三四五六七八九十]{4,5}\s*年/.test(text)) parts.push('年')
  if (/[零〇一二三四五六七八九十]{1,3}\s*月/.test(text)) parts.push('月')
  if (/[零〇一二三四五六七八九十]{1,3}\s*日/.test(text)) parts.push('日')
  return parts.length ? parts.join('+') : null
}

function findDateSameRow(keyword: DocLine, lines: DocLine[]): string | null {
  const candidates = lines
    .filter((line) => line !== keyword)
    .filter((line) => Math.abs(line.centerY - keyword.centerY) < 15 && line.x0 > keyword.x1)
    .sort((a, b) => a.x0 - keyword.x1 - (b.x0 - keyword.x1))
  for (const candidate of candidates) {
    const date = extractChineseDate(candidate.text)
    if (date) return date
  }
  return null
}

function findDateNextRow(keyword: DocLine, lines: DocLine[]): string | null {
  const below = lines.filter((line) => line.centerY > keyword.centerY + 10)
  if (!below.length) return null
  below.sort((a, b) => a.centerY - b.centerY)
  const firstY = below[0].centerY
  const strict = below.filter(
    (line) =>
      !(
        Math.abs(line.centerY - firstY) < 15 &&
        line.x0 < keyword.x1 + 50 &&
        line.x1 > keyword.x0 - 50
      ),
  )
  const loose = below.filter((line) => Math.abs(line.centerY - firstY) < 15)
  const row = strict.length ? strict : loose
  row.sort((a, b) => a.x0 - b.x0)
  const combined = row.map((line) => line.text).join(' ')
  const date = extractChineseDate(combined)
  if (date) return date
  if (!extractPartialChineseDate(combined)) return null
  const remaining = below.filter((line) => line.centerY > firstY + 10)
  if (!remaining.length) return null
  remaining.sort((a, b) => a.centerY - b.centerY)
  const secondY = remaining[0].centerY
  const secondStrict = remaining.filter(
    (line) =>
      !(
        Math.abs(line.centerY - secondY) < 15 &&
        line.x0 < keyword.x1 + 50 &&
        line.x1 > keyword.x0 - 50
      ),
  )
  const secondRow = secondStrict.length
    ? secondStrict
    : remaining.filter((line) => Math.abs(line.centerY - secondY) < 15)
  secondRow.sort((a, b) => a.x0 - b.x0)
  return extractChineseDate(combined + secondRow.map((line) => line.text).join(' '))
}

export function findDateBySpatialRelation(lines: DocLine[], keyword = '批准日期'): string | null {
  const keywordLine = lines.find((line) => line.text.includes(keyword))
  if (!keywordLine) return null
  const position = keywordLine.text.indexOf(keyword)
  const after = keywordLine.text
    .slice(position + keyword.length)
    .replace(/^[：:\s]+/, '')
  if (after) {
    const date = extractChineseDate(after)
    if (date) return date
  }
  return findDateSameRow(keywordLine, lines) ?? findDateNextRow(keywordLine, lines)
}

export function extractDateCertificateFallback(text: string | null): string | null {
  if (!text || !text.includes('批准日期')) return null
  const position = text.indexOf('批准日期')
  const nearby = text.slice(Math.max(0, position), Math.min(text.length, position + 200))
  const match = /([零〇一二三四五六七八九十]{4,5}年[零〇一二三四五六七八九十]{1,2}月[零〇一二三四五六七八九十]{1,2}日)/.exec(
    nearby,
  )
  if (match) return chineseDateToArabic(match[1])
  return formatDateEnhanced(nearby)
}

export function extractDateReceiptFromSources(sources: Array<[string, string]>, log: (message: string) => void): string | null {
  if (!sources.length) return null
  const allDates: DateInfo[] = []
  for (const [sourceName, sourceText] of sources) {
    for (const item of findAllDates(sourceText)) {
      allDates.push({ ...item, source: sourceName })
    }
  }
  const fullText = sources.map(([, text]) => text).join('\n')
  const looseDates = findAllDates(fullText, true)
  const existing = new Set(allDates.map((item) => `${item.date}:${item.position}`))
  for (const item of looseDates) {
    if (existing.has(`${item.date}:${item.position}`)) continue
    allDates.push({ ...item, source: '宽松匹配' })
  }
  if (!allDates.length) return null

  const grouped = new Map<string, DateInfo[]>()
  for (const item of allDates) {
    const key = item.source ?? '未知'
    grouped.set(key, [...(grouped.get(key) ?? []), item])
  }
  const formatted: FormattedDate[] = []
  const seen = new Set<string>()
  for (const [sourceName, items] of grouped) {
    for (const item of buildFormattedDates(sourceName, items)) {
      if (seen.has(item.formatted)) continue
      seen.add(item.formatted)
      formatted.push(item)
    }
  }
  if (!formatted.length) return null
  const latest = formatted.reduce((best, item) => (item.formatted > best.formatted ? item : best))
  log(`受理通知书日期选择: ${latest.original} -> ${latest.formatted} 来源: ${latest.source}`)
  return latest.formatted
}

export async function extractDateReceipt(ctx: DocContext): Promise<string | null> {
  const textSources = buildSources(ctx.bundle.normalText, ctx.bundle.deepText, null)
  const result = extractDateReceiptFromSources(textSources, ctx.log)
  if (result) return result
  if (!ctx.bundle.useOcr) return null
  return extractDateReceiptFromSources(
    buildSources(ctx.bundle.normalText, ctx.bundle.deepText, ctx.bundle.ocrText),
    ctx.log,
  )
}

export function extractDatePaymentFromSources(sources: Array<[string, string]>, log: (message: string) => void): string | null {
  for (const [sourceName, text] of sources) {
    let dates = findAllDates(text)
    if (!dates.length) dates = findAllDates(text, true)
    if (!dates.length) continue
    const formatted = buildFormattedDates(sourceName, dates)
    if (!formatted.length) continue
    const chosen = formatted.reduce((best, item) => (item.position > best.position ? item : best))
    log(`缴费通知书日期选择: ${chosen.original} -> ${chosen.formatted} 来源: ${sourceName}`)
    return chosen.formatted
  }
  return null
}

export async function extractDatePaymentNotice(ctx: DocContext): Promise<string | null> {
  const result = extractDatePaymentFromSources(
    buildSources(ctx.bundle.normalText, ctx.bundle.deepText, null),
    ctx.log,
  )
  if (result) return result
  if (!ctx.bundle.useOcr) return null
  return extractDatePaymentFromSources(
    buildSources(ctx.bundle.normalText, ctx.bundle.deepText, ctx.bundle.ocrText),
    ctx.log,
  )
}

export async function extractDateCertificate(ctx: DocContext, docType = '注册证'): Promise<string | null> {
  for (const [sourceName, text] of [
    ['普通提取', ctx.bundle.normalText],
    ['深度提取', ctx.bundle.deepText],
  ] as Array<[string, string | null]>) {
    const fallback = extractDateCertificateFallback(text)
    if (fallback) {
      ctx.log(`${docType} 批准日期文本兜底成功: ${sourceName} -> ${fallback}`)
      return fallback
    }
  }

  if (ctx.bundle.useOcr) {
    const ocrPages = await ctx.getOcrPages(1)
    for (let index = 0; index < ocrPages.length; index += 1) {
      const result = findDateBySpatialRelation(ocrPages[index].lines, '批准日期')
      if (result) {
        ctx.log(`${docType} 批准日期 OCR 空间定位成功，第 ${index + 1} 页: ${result}`)
        return result
      }
    }
  }

  if (ctx.pdf) {
    const maxPages = Math.min(ctx.pdf.numPages, 1)
    for (let pageNumber = 1; pageNumber <= maxPages; pageNumber += 1) {
      const page = await ctx.getPageData(pageNumber)
      const result = findDateBySpatialRelation(page.lines, '批准日期')
      if (result) {
        ctx.log(`${docType} 批准日期 PDF 坐标兜底成功: ${result}`)
        return result
      }
    }
  }

  if (ctx.bundle.ocrText) {
    const fallback = extractDateCertificateFallback(ctx.bundle.ocrText)
    if (fallback) {
      ctx.log(`${docType} 批准日期 OCR 文本兜底成功: ${fallback}`)
      return fallback
    }
  }
  return null
}

function findAnchorPositions(text: string, anchors: string[]): Array<[string, number]> {
  const positions: Array<[string, number]> = []
  for (const anchor of anchors) {
    let index = text.indexOf(anchor)
    while (index >= 0) {
      positions.push([anchor, index])
      index = text.indexOf(anchor, index + anchor.length)
    }
  }
  return positions
}

export function extractDateReviewFromSources(
  sources: Array<[string, string]>,
  log: (message: string) => void,
): string | null {
  if (!sources.length) return null
  const allFormatted: FormattedDate[] = []
  for (const [sourceName, text] of sources) {
    let dates = findAllDates(text)
    if (!dates.length) dates = findAllDates(text, true)
    if (!dates.length) continue
    const formatted = buildFormattedDates(sourceName, dates)
    if (!formatted.length) continue
    allFormatted.push(...formatted)
    const anchors = findAnchorPositions(text, ['受理日期', '日期'])
    if (!anchors.length) continue
    let best: FormattedDate | null = null
    let bestDistance = Number.POSITIVE_INFINITY
    let bestAnchor = ''
    for (const item of formatted) {
      for (const [anchor, position] of anchors) {
        const distance = Math.abs(item.position - position)
        if (distance < bestDistance) {
          bestDistance = distance
          best = item
          bestAnchor = anchor
        }
      }
    }
    if (best) {
      log(`审评补正通知书选择与 ${bestAnchor} 最近的日期: ${best.formatted}`)
      return best.formatted
    }
  }
  const unique = Array.from(new Set(allFormatted.map((item) => item.formatted)))
  if (unique.length === 1) {
    log(`审评补正通知书全文唯一日期: ${unique[0]}`)
    return unique[0]
  }
  return null
}

export async function extractDateReviewNotice(ctx: DocContext): Promise<string | null> {
  const result = extractDateReviewFromSources(
    buildSources(ctx.bundle.normalText, ctx.bundle.deepText, null),
    ctx.log,
  )
  if (result) return result
  if (!ctx.bundle.useOcr) return null
  return extractDateReviewFromSources(
    buildSources(ctx.bundle.normalText, ctx.bundle.deepText, ctx.bundle.ocrText),
    ctx.log,
  )
}

export function extractDateAcceptanceFromSources(
  sources: Array<[string, string]>,
  log: (message: string) => void,
): string | null {
  for (const [, text] of sources) {
    let dates = findAllDates(text)
    if (!dates.length) dates = findAllDates(text, true)
    if (!dates.length) continue
    const formatted = buildFormattedDates('第一页', dates)
    if (!formatted.length) continue
    if (formatted.length === 1) {
      log(`受理补正通知书第一页唯一日期: ${formatted[0].formatted}`)
      return formatted[0].formatted
    }
    const chosen = formatted.reduce((best, item) => (item.position > best.position ? item : best))
    log(`受理补正通知书第一页选择靠后日期: ${chosen.formatted}`)
    return chosen.formatted
  }
  return null
}

export async function extractDateAcceptanceCorrection(ctx: DocContext): Promise<string | null> {
  const firstPageNormal = ctx.pdf ? (await ctx.getPageData(1)).text : ctx.bundle.normalText
  const sources = buildSources(firstPageNormal, ctx.bundle.deepText, null)
  const result = extractDateAcceptanceFromSources(sources, ctx.log)
  if (result) return result
  if (!ctx.bundle.useOcr) return null
  return extractDateAcceptanceFromSources(
    buildSources(firstPageNormal, ctx.bundle.deepText, ctx.bundle.ocrText),
    ctx.log,
  )
}

export function extractDateChange(ctx: DocContext): Promise<string | null> {
  return extractDateCertificate(ctx, '变更批件')
}
