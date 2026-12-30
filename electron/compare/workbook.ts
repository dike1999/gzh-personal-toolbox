import ExcelJS from 'exceljs'
import type { Cell, Worksheet } from 'exceljs'
import type {
  CompareExportCombo,
  CompareExportDiff,
  CompareExportPayload,
  CompareExportSpan,
} from '../../src/shared/types'

const { Workbook } = ExcelJS

const COLORS = {
  headerFill: 'FFD9EAF7',
  border: 'FFD9DEE5',
  text: 'FF1F2937',
  muted: 'FF8A8F98',
  aFill: 'FFFDECEC',
  bFill: 'FFEAF7EF',
  neutralFill: 'FFF5F7FA',
  identityFill: 'FFF4F7FB',
  aText: 'FFC62828',
  bText: 'FF0F7B4F',
  spaceText: 'FFB45309',
  aTagFill: 'FFEEF3FF',
  aTagText: 'FF1D4ED8',
  bTagFill: 'FFEAF7EF',
  bTagText: 'FF0F7B4F',
}

const TYPE_FILLS: Record<string, string> = {
  漏填: 'FFFEF3E2',
  多填: 'FFFEF3E2',
  文字不符: 'FFFDECEC',
  空格符号不符: 'FFEEF4FF',
  勾选不符: 'FFF3EEFB',
  勾选待确认: 'FFF6F2FA',
  无差异: 'FFEAF7EF',
}

const DETAIL_HEADERS = [
  '组合编号',
  '版本',
  '页码',
  '位置/字段',
  '差异类型',
  '文件',
  '文件名',
  '所在文件夹',
  '填写内容',
  '差异说明',
  '识别状态',
  '日期',
  '校验码',
  '注册证号',
  '产品名称',
]

const DETAIL_WIDTHS = [10, 18, 8, 24, 14, 10, 30, 24, 46, 42, 18, 14, 20, 20, 28]

const SUMMARY_HEADERS = [
  '组合编号',
  '版本',
  '比对时间',
  '文件 A',
  '文件 A 所在文件夹',
  '文件 A 页数',
  '文件 B',
  '文件 B 所在文件夹',
  '文件 B 页数',
  '差异总数',
  '漏填',
  '多填',
  '文字不符',
  '空格符号不符',
  '勾选不符',
  'OCR 待复核',
  '勾选待确认',
]

const SUMMARY_WIDTHS = [10, 18, 20, 30, 24, 10, 30, 24, 10, 10, 8, 8, 10, 14, 12, 12, 12]

function solidFill(argb: string) {
  return { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } }
}

function columnLetter(index: number): string {
  let value = index
  let letters = ''
  while (value > 0) {
    const remainder = (value - 1) % 26
    letters = String.fromCharCode(65 + remainder) + letters
    value = Math.floor((value - 1) / 26)
  }
  return letters
}

function styleHeader(sheet: Worksheet, widths: number[]): void {
  const header = sheet.getRow(1)
  header.font = { bold: true, color: { argb: COLORS.text } }
  header.fill = solidFill(COLORS.headerFill)
  header.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
  header.height = 24
  widths.forEach((width, index) => {
    sheet.getColumn(index + 1).width = width
  })
  sheet.views = [{ state: 'frozen', ySplit: 1 }]
}

function countCombo(combo: CompareExportCombo): {
  total: number
  missed: number
  extra: number
  text: number
  symbol: number
  checkbox: number
  checkboxPending: number
  ocrPending: number
} {
  const counts = {
    total: combo.diffs.length,
    missed: 0,
    extra: 0,
    text: 0,
    symbol: 0,
    checkbox: 0,
    checkboxPending: 0,
    ocrPending: 0,
  }
  for (const diff of combo.diffs) {
    if (diff.type === '漏填') counts.missed += 1
    else if (diff.type === '多填') counts.extra += 1
    else if (diff.type === '文字不符') counts.text += 1
    else if (diff.type === '空格符号不符') counts.symbol += 1
    else if (diff.type === '勾选不符') {
      if (diff.matchUncertain) counts.checkboxPending += 1
      else counts.checkbox += 1
    }
    if (diff.hasOcr && !diff.reviewed) counts.ocrPending += 1
  }
  return counts
}

function displayUnits(text: string): number {
  let units = 0
  for (const char of text) {
    if (char === '\n') continue
    units += char.charCodeAt(0) > 0xff ? 2 : 1
  }
  return units
}

function estimateHeight(text: string, width: number): number {
  if (!text) return 20
  const usable = Math.max(4, width - 2)
  let lines = 0
  for (const line of text.split('\n')) {
    lines += Math.max(1, Math.ceil(displayUnits(line) / usable))
  }
  return Math.min(320, Math.max(20, lines * 15 + 4))
}

function spanText(spans: CompareExportSpan[]): string {
  return spans.map((span) => span.text).join('')
}

function sideRuns(
  side: 'a' | 'b',
  spans: CompareExportSpan[],
  fallbackText: string,
  emptyText: string,
): Array<{ text: string; font: Partial<ExcelJS.Font> }> {
  if (!spans.length) {
    if (!fallbackText) {
      return [{ text: emptyText, font: { italic: true, color: { argb: COLORS.muted } } }]
    }
    return [{
      text: fallbackText,
      font: { bold: true, color: { argb: side === 'a' ? COLORS.aText : COLORS.bText } },
    }]
  }
  return spans.map((span) => {
    if (span.kind === 'equal') {
      return { text: span.text, font: { color: { argb: COLORS.text } } }
    }
    const color = span.kind === 'space'
      ? COLORS.spaceText
      : side === 'a'
        ? COLORS.aText
        : COLORS.bText
    return { text: span.text, font: { bold: true, color: { argb: color } } }
  })
}

function recognitionStatus(diff: CompareExportDiff): string {
  const status = !diff.hasOcr
    ? diff.type === '勾选不符' && diff.matchUncertain ? '' : '精确文本'
    : diff.reviewed
      ? 'OCR（已复核）'
      : 'OCR（待复核）'
  const extras: string[] = []
  if (diff.lowConfidence) extras.push('低置信度')
  if (diff.matchUncertain) extras.push('匹配待确认')
  return [status, ...extras].filter(Boolean).join(' · ')
}

function styleCell(
  cell: Cell,
  options: { fill?: string; bold?: boolean; color?: string; align?: 'left' | 'center' } = {},
): void {
  cell.alignment = {
    vertical: 'top',
    horizontal: options.align ?? 'left',
    wrapText: true,
  }
  if (options.fill) cell.fill = solidFill(options.fill)
  if (options.bold || options.color) {
    cell.font = {
      ...(options.bold ? { bold: true } : {}),
      ...(options.color ? { color: { argb: options.color } } : {}),
    }
  }
  cell.border = {
    bottom: { style: 'thin', color: { argb: COLORS.border } },
  }
}

function writeDetailBlock(
  sheet: Worksheet,
  startRow: number,
  combo: CompareExportCombo,
  diff: CompareExportDiff | null,
): number {
  const rowA = startRow
  const rowB = startRow + 1
  const isNoDiff = !diff
  const location = diff ? diff.location : '—'
  const typeLabel = diff ? diff.type === '勾选不符' && diff.matchUncertain ? '勾选待确认' : diff.type : '无差异'
  const reason = diff ? diff.reason : '两份文件内容一致，未发现差异'
  const status = diff ? recognitionStatus(diff) : '—'
  const page = diff ? diff.page : '—'

  const aSpans = diff?.aSpans ?? []
  const bSpans = diff?.bSpans ?? []
  const contentTextA = isNoDiff ? '（未发现差异）' : spanText(aSpans) || diff?.aText || ''
  const contentTextB = isNoDiff ? '（未发现差异）' : spanText(bSpans) || diff?.bText || ''

  const rows: Array<{ row: number; side: 'a' | 'b' }> = [
    { row: rowA, side: 'a' },
    { row: rowB, side: 'b' },
  ]
  for (const { row, side } of rows) {
    const file = side === 'a' ? combo.files.a : combo.files.b
    const sideLabel = side === 'a' ? '文件 A' : '文件 B'
    const tagFill = side === 'a' ? COLORS.aTagFill : COLORS.bTagFill
    const tagText = side === 'a' ? COLORS.aTagText : COLORS.bTagText
    const contentFill = isNoDiff
      ? COLORS.neutralFill
      : side === 'a'
        ? COLORS.aFill
        : COLORS.bFill
    const spans = side === 'a' ? aSpans : bSpans
    const fallbackText = side === 'a' ? diff?.aText ?? '' : diff?.bText ?? ''
    const emptyText = '（空）'

    const fileCell = sheet.getCell(row, 6)
    fileCell.value = sideLabel
    styleCell(fileCell, { fill: tagFill, bold: true, color: tagText })

    const nameCell = sheet.getCell(row, 7)
    nameCell.value = file.name
    styleCell(nameCell)

    const folderCell = sheet.getCell(row, 8)
    folderCell.value = file.folder
    styleCell(folderCell, { color: COLORS.muted })

    const contentCell = sheet.getCell(row, 9)
    if (isNoDiff) {
      contentCell.value = '（未发现差异）'
      contentCell.font = { italic: true, color: { argb: COLORS.muted } }
    } else {
      contentCell.value = {
        richText: sideRuns(side, spans, fallbackText, emptyText),
      }
    }
    styleCell(contentCell, { fill: contentFill })

    const isIdentityRow = combo.identityFile === side
    const identityValues = [
      combo.identity.date,
      combo.identity.verifyCode,
      combo.identity.certNo,
      combo.identity.productName,
    ]
    for (let index = 0; index < 4; index += 1) {
      const fieldCell = sheet.getCell(row, 12 + index)
      fieldCell.value = isIdentityRow ? identityValues[index] : ''
      styleCell(fieldCell, isIdentityRow ? { fill: COLORS.identityFill } : {})
    }
  }

  const sharedCells: Array<{ col: number; value: string | number }> = [
    { col: 1, value: combo.seq },
    { col: 2, value: combo.versionLabel },
    { col: 3, value: page },
    { col: 4, value: location },
    { col: 5, value: typeLabel },
    { col: 10, value: reason },
    { col: 11, value: status },
  ]
  for (const item of sharedCells) {
    const cell = sheet.getCell(rowA, item.col)
    cell.value = item.value
    if (item.col === 5) {
      styleCell(cell, { fill: TYPE_FILLS[typeLabel] ?? COLORS.neutralFill, bold: true })
    } else if (item.col === 1 || item.col === 3 || item.col === 2) {
      styleCell(cell, { align: item.col === 1 || item.col === 3 ? 'center' : 'left' })
    } else {
      styleCell(cell)
    }
    sheet.mergeCells(rowA, item.col, rowB, item.col)
  }

  const heightA = Math.max(
    estimateHeight(combo.files.a.name, DETAIL_WIDTHS[6]),
    estimateHeight(combo.files.a.folder, DETAIL_WIDTHS[7]),
    estimateHeight(contentTextA || '（空）', DETAIL_WIDTHS[8]),
  )
  const heightB = Math.max(
    estimateHeight(combo.files.b.name, DETAIL_WIDTHS[6]),
    estimateHeight(combo.files.b.folder, DETAIL_WIDTHS[7]),
    estimateHeight(contentTextB || '（空）', DETAIL_WIDTHS[8]),
  )
  const sharedHeight = Math.max(
    estimateHeight(location, DETAIL_WIDTHS[3]),
    estimateHeight(String(reason), DETAIL_WIDTHS[9]),
    estimateHeight(status, DETAIL_WIDTHS[10]),
  )
  let finalA = heightA
  let finalB = heightB
  if (finalA + finalB < sharedHeight) {
    const extra = Math.ceil((sharedHeight - finalA - finalB) / 2)
    finalA += extra
    finalB += extra
  }
  sheet.getRow(rowA).height = finalA
  sheet.getRow(rowB).height = finalB
  return rowB + 1
}

function addDetailSheet(workbook: ExcelJS.Workbook, payload: CompareExportPayload): void {
  const sheet = workbook.addWorksheet('差异明细')
  sheet.addRow(DETAIL_HEADERS)
  styleHeader(sheet, DETAIL_WIDTHS)

  let row = 2
  for (const combo of payload.combos) {
    if (!combo.diffs.length) {
      row = writeDetailBlock(sheet, row, combo, null)
      continue
    }
    for (const diff of combo.diffs) {
      row = writeDetailBlock(sheet, row, combo, diff)
    }
  }
  sheet.autoFilter = undefined
}

function addSummarySheet(workbook: ExcelJS.Workbook, payload: CompareExportPayload): void {
  const sheet = workbook.addWorksheet('比对汇总')
  sheet.addRow(SUMMARY_HEADERS)
  styleHeader(sheet, SUMMARY_WIDTHS)
  for (const combo of payload.combos) {
    const counts = countCombo(combo)
    const row = sheet.addRow([
      combo.seq,
      combo.versionLabel,
      combo.comparedAt,
      combo.files.a.name,
      combo.files.a.folder,
      combo.files.a.pageCount,
      combo.files.b.name,
      combo.files.b.folder,
      combo.files.b.pageCount,
      counts.total,
      counts.missed,
      counts.extra,
      counts.text,
      counts.symbol,
      counts.checkbox,
      counts.ocrPending,
      counts.checkboxPending,
    ])
    row.eachCell((cell, colNumber) => {
      const centered = colNumber === 1 || colNumber === 6 || colNumber === 9
        || (colNumber >= 10 && colNumber <= 17)
      styleCell(cell, {
        align: centered ? 'center' : 'left',
        fill: counts.total === 0 && colNumber === 10 ? 'FFEAF7EF' : undefined,
      })
    })
  }
  sheet.autoFilter = {
    from: 'A1',
    to: `${columnLetter(SUMMARY_WIDTHS.length)}1`,
  }
}

export async function buildCompareWorkbook(payload: CompareExportPayload): Promise<Buffer> {
  const workbook = new Workbook()
  workbook.creator = 'GZH 个人工具箱'
  workbook.created = new Date()
  workbook.views = [{ x: 0, y: 0, width: 20000, height: 12000, firstSheet: 0, activeTab: 0, visibility: 'visible' }]

  addDetailSheet(workbook, payload)
  addSummarySheet(workbook, payload)

  const buffer = await workbook.xlsx.writeBuffer()
  return Buffer.from(new Uint8Array(buffer))
}
