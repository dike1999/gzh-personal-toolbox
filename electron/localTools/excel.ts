import path from 'node:path'
import { Workbook, type CellValue, type Worksheet } from 'exceljs'

export function cellText(value: CellValue): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return normalizeCellNumber(value.trim())
  if (typeof value === 'number') return normalizeCellNumber(String(value))
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (value instanceof Date) {
    const pad = (input: number) => String(input).padStart(2, '0')
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
  }
  if ('richText' in value && Array.isArray(value.richText)) {
    return value.richText.map((item) => item.text).join('').trim()
  }
  if ('text' in value && typeof value.text === 'string') return value.text.trim()
  if ('result' in value) return cellText(value.result as CellValue)
  return String(value).trim()
}

function normalizeCellNumber(value: string): string {
  if (value.endsWith('.0')) {
    const candidate = value.slice(0, -2)
    if (/^\d+$/.test(candidate)) return candidate
  }
  return value
}

export function normalizeHeader(value: CellValue): string {
  return cellText(value).replace(/\s+/g, '')
}

export interface LoadedSheet {
  workbook: Workbook
  sheet: Worksheet
  sheetName: string
  headers: string[]
  headerMap: Map<string, number>
  rows: Array<{ row: number; values: CellValue[] }>
}

export async function loadSheet(
  filePath: string,
  sheetName?: string,
): Promise<LoadedSheet> {
  const workbook = new Workbook()
  await workbook.xlsx.readFile(filePath)
  const sheet = sheetName ? workbook.getWorksheet(sheetName) : workbook.worksheets[0]
  if (!sheet) throw new Error(`工作表不存在：${sheetName ?? '(第一个工作表)'}`)
  const headers: string[] = []
  const headerMap = new Map<string, number>()
  const columnCount = Math.max(sheet.columnCount, 1)
  for (let column = 1; column <= columnCount; column += 1) {
    const header = normalizeHeader(sheet.getCell(1, column).value)
    headers.push(header)
    if (header && !headerMap.has(header)) headerMap.set(header, column)
  }
  const rows: Array<{ row: number; values: CellValue[] }> = []
  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber += 1) {
    const values: CellValue[] = []
    for (let column = 1; column <= columnCount; column += 1) {
      values.push(sheet.getCell(rowNumber, column).value)
    }
    rows.push({ row: rowNumber, values })
  }
  return { workbook, sheet, sheetName: sheet.name, headers, headerMap, rows }
}

export function readColumn(row: CellValue[], headerMap: Map<string, number>, name: string): string {
  const column = headerMap.get(name)
  return column ? cellText(row[column - 1]) : ''
}

export function uniqueOutputPath(filePath: string, suffix: string): string {
  const dir = path.dirname(filePath)
  const ext = path.extname(filePath)
  const base = path.basename(filePath, ext)
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\..+$/, '')
    .replace('T', '_')
  return path.join(dir, `${base}${suffix}_${stamp}${ext}`)
}
