import type { CompareIdentityFields, DocumentData, PageFields } from '../types'

const DATE_WITH_SEPARATOR = /(?<!\d)(?:19|20)\d{2}[-_.年](?:0?[1-9]|1[0-2])[-_.月](?:0?[1-9]|[12]\d|3[01])日?(?!\d)/g
const DATE_COMPACT = /(?<!\d)(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?!\d)/g
const DATE_PARTS = /(\d{4})\D?(\d{1,2})\D?(\d{1,2})/
const CERT_CODE = /[国京沪津渝冀晋蒙辽吉黑苏浙皖闽赣鲁豫鄂湘粤桂琼川贵云藏陕甘青宁新][\u4e00-\u9fa5]{1,4}注(?:进|准|许|备|销)?\s*\d{8,16}/
const NEXT_LABEL = /(?:申请人|代理人|注册人|注册证编号|注册证号|校验码|产品管理类别|产品名称|英文|原文|中文|型号|规格|结构及组成|适用范围|生产地址|住所|联系人|联系电话|电话|传真|邮箱|邮编|日期|管理类别)[：:]/
const VERIFY_CODE = /^[0-9A-Za-z]{4,32}/

export const EMPTY_IDENTITY: CompareIdentityFields = {
  date: '',
  verifyCode: '',
  certNo: '',
  productName: '',
}

function dateParts(token: string): [number, number, number] | null {
  const match = DATE_PARTS.exec(token)
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function isValidDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
}

export function extractFilenameDate(filename: string): string {
  const stem = filename.replace(/\.[^./\\]+$/, '')
  const hits: Array<{ index: number; token: string }> = []
  for (const pattern of [DATE_WITH_SEPARATOR, DATE_COMPACT]) {
    pattern.lastIndex = 0
    let match = pattern.exec(stem)
    while (match) {
      const parts = dateParts(match[0])
      if (parts && isValidDate(parts[0], parts[1], parts[2])) {
        hits.push({ index: match.index, token: match[0] })
      }
      match = pattern.exec(stem)
    }
  }
  hits.sort((a, b) => a.index - b.index)
  return hits.length ? hits[hits.length - 1].token : ''
}

export function dateSortValue(token: string): number {
  const parts = dateParts(token)
  if (!parts || !isValidDate(parts[0], parts[1], parts[2])) return Number.NEGATIVE_INFINITY
  return Date.UTC(parts[0], parts[1] - 1, parts[2])
}

function compactLabel(label: string): string {
  return label.replace(/[\s\u3000/·、,，()（）【】[\]]+/g, '')
}

function normalizeValue(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function cleanVerifyCode(raw: string): string {
  const text = raw.replace(/\s+/g, '')
  if (!text || text === '/') return ''
  const leading = VERIFY_CODE.exec(text)
  if (leading) return leading[0]
  return /^[0-9A-Za-z-]{4,32}$/.test(text) ? text : ''
}

function cleanCertNo(raw: string): string {
  const text = raw.replace(/\s+/g, '')
  if (!text) return ''
  const match = CERT_CODE.exec(text)
  if (match) return match[0].replace(/\s+/g, '')
  if (/[：:]/.test(text)) return ''
  return /^[\u4e00-\u9fa5A-Za-z0-9-]{6,40}$/.test(text) && /\d{6,}/.test(text) ? text : ''
}

function cleanProductName(raw: string): string {
  let text = normalizeValue(raw)
  if (!text || text === '/' || text === '无') return ''
  const next = NEXT_LABEL.exec(text)
  if (next) {
    if (next.index === 0) return ''
    text = text.slice(0, next.index).trim()
  }
  text = text.replace(/[：:；;，,。]+$/, '').trim()
  if (text.length < 2 || text.length > 80) return ''
  if (/^(?:中文|英文|原文|产品名称)$/.test(text)) return ''
  if (text.includes('中文原文') || text.includes('产品名称')) return ''
  return text
}

interface LabeledValue {
  page: number
  label: string
  value: string
}

function collectLabeledValues(pageFields: PageFields[]): LabeledValue[] {
  const values: LabeledValue[] = []
  for (const page of pageFields) {
    for (const field of page.fields) {
      const value = normalizeValue(field.text)
      if (!value) continue
      values.push({ page: page.page, label: compactLabel(field.label), value })
    }
  }
  return values
}

function docText(doc: DocumentData): string {
  return doc.pages
    .map((page) => page.runs.map((run) => run.text).join(' '))
    .join('\n')
    .replace(/\s+/g, ' ')
}

function pickVerifyCode(values: LabeledValue[], text: string): string {
  const matches = values.filter((item) => item.label.includes('校验码'))
  const ordered = [
    ...matches.filter((item) => item.label === '校验码'),
    ...matches.filter((item) => item.label !== '校验码'),
  ]
  for (const item of ordered) {
    const code = cleanVerifyCode(item.value)
    if (code) return code
  }
  const fallback = /校验码\s*[：:]?\s*([0-9A-Za-z]{4,32})/.exec(text)
  return fallback ? fallback[1] : ''
}

function pickCertNo(values: LabeledValue[], text: string): string {
  const isCertLabel = (label: string) => label === '注册证编号' || label === '注册证号'
    || label.includes('注册证编号') || label.includes('注册证号')
  const matches = values.filter((item) => isCertLabel(item.label))
  for (const item of matches) {
    const code = cleanCertNo(item.value)
    if (code) return code
  }
  const labeled = /(?:注册证编号|注册证号)\s*[：:]?\s*([\u4e00-\u9fa5A-Za-z0-9-]{6,40})/.exec(text)
  if (labeled) {
    const code = cleanCertNo(labeled[1])
    if (code) return code
  }
  const fallback = CERT_CODE.exec(text)
  return fallback ? fallback[0].replace(/\s+/g, '') : ''
}

function pickProductName(values: LabeledValue[], text: string): string {
  const exact = values.filter((item) => item.label === '产品名称')
  const chinese = values.filter((item) => item.label.includes('产品名称')
    && item.label.includes('中文')
    && !item.label.includes('英文')
    && !item.label.includes('原文'))
  const loose = values.filter((item) => item.label.startsWith('产品名称')
    && !item.label.includes('英文'))
  const ordered = [...exact, ...chinese, ...loose]
  for (const item of ordered) {
    const name = cleanProductName(item.value)
    if (name) return name
  }
  const fallback = /产品名称\s*[：:]\s*([^\n]{1,80})/.exec(text)
  return fallback ? cleanProductName(fallback[1]) : ''
}

export function extractDocIdentity(doc: DocumentData, pageFields: PageFields[]): CompareIdentityFields {
  const values = collectLabeledValues(pageFields)
  const text = docText(doc)
  return {
    date: extractFilenameDate(doc.name),
    verifyCode: pickVerifyCode(values, text),
    certNo: pickCertNo(values, text),
    productName: pickProductName(values, text),
  }
}

export function autoSourceOf(a: CompareIdentityFields, b: CompareIdentityFields): 'a' | 'b' {
  if (a.date && !b.date) return 'a'
  if (b.date && !a.date) return 'b'
  if (a.date && b.date) {
    const left = dateSortValue(a.date)
    const right = dateSortValue(b.date)
    if (left > right) return 'a'
    return 'b'
  }
  return 'b'
}

export function resolveSourceIdentity(
  mode: 'auto' | 'a' | 'b',
  a: CompareIdentityFields,
  b: CompareIdentityFields,
): { source: 'a' | 'b'; fields: CompareIdentityFields } {
  const source = mode === 'a' ? 'a' : mode === 'b' ? 'b' : autoSourceOf(a, b)
  return { source, fields: source === 'a' ? a : b }
}
