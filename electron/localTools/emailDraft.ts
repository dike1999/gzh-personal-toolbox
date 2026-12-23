import { atomicSave, localTarget } from './output'
import { existsSync } from 'node:fs'
import { promises as fs } from 'node:fs'
import { Workbook } from 'exceljs'
import path from 'node:path'
import type { CellValue } from 'exceljs'
import type {
  EmailDraftJob,
  EmailDraftOptions,
  EmailDraftRecord,
  EmailDraftRunResult,
  RaProcessSettings,
  ToolUserProfile,
} from '../../src/shared/types'
import { cellText, loadSheet, normalizeHeader } from './excel'
import { loadToolConfig, requireRaProcessSettings } from './config'
import {
  dismissBlockingOverlay,
  launchChrome,
  waitForUrlContains,
} from './browser'
import { createOutlookDrafts } from './outlook'

const ALLOWED_EXTS = new Set(['.pdf', '.docx'])
const UNMATCHED_OU_TEXT = '未匹配到'
const EMPTY_OU_TEXT = '匹配为空'
interface TrackingRow {
  excelRow: number
  ou: string
  ra: string
  projectNo: string
  acceptNo: string
  acceptDate: string
  reviewDate: string
  preReview: string
}

interface CorrectionMatch {
  rowData: TrackingRow
  dateRaw: string
  dateName: string
}

interface LookupResult {
  lookup: Map<string, Record<string, string>>
  duplicates: string[]
}

interface TrackingData {
  acceptance: Map<string, TrackingRow>
  correction: Map<string, CorrectionMatch>
  duplicates: string[]
}

function normalizeText(value: unknown): string {
  if (value === null || value === undefined) return ''
  let text = String(value).trim()
  if (text.endsWith('.0')) {
    const candidate = text.slice(0, -2)
    if (/^\d+$/.test(candidate)) text = candidate
  }
  return text
}

function splitMultiValues(value: unknown): string[] {
  const text = normalizeText(value)
  if (!text) return []
  return text
    .split(/[,\n;；/、]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

function firstAlnumToken(stem: string): string {
  return /^([A-Za-z0-9]+)/.exec(stem)?.[1] ?? ''
}

function extractPreReviewKey(stem: string): string {
  const text = stem.normalize('NFKC').trim().replace(/^\uFEFF/, '')
  const head = /^([A-Za-z0-9]{10})/.exec(text)
  if (head) return head[1].toUpperCase()
  const tail = /([A-Za-z0-9]{10})$/.exec(text)
  return tail ? tail[1].toUpperCase() : ''
}

function classifyFile(
  fileName: string,
  rules: Array<{
    type: string
    role: 'receipt' | 'payment' | 'correction' | 'review' | 'preReview'
    keywords: string[]
    keyMode: 'firstN' | 'preReview'
    keyLength?: number
  }>,
): { type: string; key: string; role: string } {
  const stem = path.parse(fileName).name
  for (const rule of rules) {
    if (!rule.keywords.some((keyword) => stem.includes(keyword))) continue
    if (rule.keyMode === 'preReview') {
      return { type: rule.type, key: extractPreReviewKey(stem), role: rule.role }
    }
    return {
      type: rule.type,
      key: firstAlnumToken(stem).slice(0, rule.keyLength ?? 10),
      role: rule.role,
    }
  }
  return { type: '', key: '', role: '' }
}

function extractFilenameAcceptanceDate(stem: string): string {
  const parts = stem.split('-')
  if (parts.length >= 2 && /^\d{8}$/.test(parts[1].trim())) {
    const token = parts[1].trim()
    return `${token.slice(0, 4)}-${token.slice(4, 6)}-${token.slice(6, 8)}`
  }
  const match = /(\d{8})/.exec(stem)
  return match
    ? `${match[1].slice(0, 4)}-${match[1].slice(4, 6)}-${match[1].slice(6, 8)}`
    : ''
}

function normalizeDateText(value: unknown): string {
  let text = normalizeText(value)
  if (!text) return ''
  text = text.replace(/年/g, '-').replace(/月/g, '-').replace(/日/g, '')
  text = text.replace(/[/.]/g, '-').replace(/\s+/g, '')
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text)
  if (match) {
    return `${match[1]}-${String(Number(match[2])).padStart(2, '0')}-${String(Number(match[3])).padStart(2, '0')}`
  }
  if (/^\d{8}$/.test(text)) {
    return `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}`
  }
  return ''
}

function compareDates(fileDate: string, trackDate: string): { result: string; note: string } {
  const rawFile = normalizeText(fileDate)
  const rawTrack = normalizeText(trackDate)
  const normFile = normalizeDateText(rawFile)
  const normTrack = normalizeDateText(rawTrack)
  if (!rawFile) return { result: '无法判断', note: '文件名里没解析出日期' }
  if (!rawTrack) return { result: '无法判断', note: '业务表日期为空' }
  if (!normFile || !normTrack) return { result: '无法判断', note: '格式无法标准化' }
  if (normFile === normTrack) return { result: '正确', note: '' }
  return { result: '不正确', note: `文件名日期=${normFile}; 业务表日期=${normTrack}` }
}

function findHeaderRow(
  headers: string[],
  rows: Array<{ row: number; values: CellValue[] }>,
  expected: string[],
): { headerRow: number; columns: Record<string, number> } | null {
  const normalizedExpected = expected.map((item) => normalizeHeader(item))
  for (let index = 0; index < Math.min(rows.length, 10); index += 1) {
    const columns: Record<string, number> = {}
    rows[index].values.forEach((value, columnIndex) => {
      const header = normalizeHeader(value)
      if (header) columns[header] = columnIndex + 1
    })
    if (normalizedExpected.every((header) => header in columns)) {
      return { headerRow: rows[index].row, columns }
    }
  }
  // Some tables keep the header row outside the data rows; check the global header list too.
  const columns: Record<string, number> = {}
  headers.forEach((header, index) => {
    if (header) columns[header] = index + 1
  })
  if (normalizedExpected.every((header) => header in columns)) {
    return { headerRow: 1, columns }
  }
  return null
}

async function loadLookupTable(
  filePath: string,
  sheetName: string,
  keyHeader: string,
  valueHeaders: string[],
): Promise<LookupResult> {
  const data = await loadSheet(filePath, sheetName)
  const found = findHeaderRow(data.headers, data.rows, [keyHeader, ...valueHeaders])
  if (!found) throw new Error(`找不到表头：${[keyHeader, ...valueHeaders].join(' / ')}`)
  const keyColumn = found.columns[normalizeHeader(keyHeader)]
  const valueColumns = valueHeaders.map((header) => found.columns[normalizeHeader(header)])
  if (!keyColumn || valueColumns.some((item) => !item)) {
    throw new Error(`表头列缺失：${sheetName}`)
  }
  const lookup = new Map<string, Record<string, string>>()
  const duplicates: string[] = []
  for (const { row, values } of data.rows) {
    if (row <= found.headerRow) continue
    const key = normalizeText(values[keyColumn - 1])
    if (!key) continue
    const record: Record<string, string> = {}
    valueHeaders.forEach((header, index) => {
      record[header] = normalizeText(values[valueColumns[index] - 1])
    })
    if (lookup.has(key)) duplicates.push(key)
    else lookup.set(key, record)
  }
  return { lookup, duplicates }
}

function findColumnContains(
  data: { headers: string[]; rows: Array<{ row: number; values: CellValue[] }> },
  keywords: string[],
): number | null {
  const normalized = keywords.map((item) => normalizeHeader(item))
  for (const { values } of data.rows.slice(0, 10)) {
    for (let index = 0; index < values.length; index += 1) {
      const header = normalizeHeader(values[index])
      if (header && normalized.some((keyword) => header.includes(keyword))) return index + 1
    }
  }
  for (let index = 0; index < data.headers.length; index += 1) {
    const header = data.headers[index]
    if (header && normalized.some((keyword) => header.includes(keyword))) return index + 1
  }
  return null
}

async function loadTrackingTable(
  filePath: string,
  settings: RaProcessSettings,
): Promise<TrackingData> {
  const data = await loadSheet(filePath)
  const acceptDateColumn = findColumnContains(
    data,
    settings.columns.tracking.acceptDateKeywords ?? [],
  )
  const projectColumn = findColumnContains(
    data,
    settings.columns.tracking.projectNoKeywords ?? [],
  )
  const acceptance = new Map<string, TrackingRow>()
  const correction = new Map<string, CorrectionMatch>()
  const duplicates: string[] = []
  for (const { row, values } of data.rows) {
    const get = (column: number) => (column > 0 ? cellText(values[column - 1]) : '')
    const { tracking } = settings.columns
    const acceptNo = get(tracking.accept).toUpperCase()
    const rowData: TrackingRow = {
      excelRow: row,
      ou: get(tracking.ou),
      ra: get(tracking.ra),
      projectNo: projectColumn ? get(projectColumn) : '',
      acceptNo,
      acceptDate: acceptDateColumn ? get(acceptDateColumn) : '',
      reviewDate: get(tracking.reviewDate),
      preReview: get(tracking.preReview),
    }
    if (acceptNo) {
      if (acceptance.has(acceptNo)) duplicates.push(acceptNo)
      else acceptance.set(acceptNo, rowData)
    }
    for (let index = 0; index < tracking.correctionPairs.length; index += 1) {
      const [codeColumn, dateColumn] = tracking.correctionPairs[index]
      const dateRaw = get(dateColumn)
      for (const token of splitMultiValues(get(codeColumn))) {
        if (correction.has(token)) continue
        correction.set(token, {
          rowData,
          dateRaw,
          dateName: tracking.correctionNames?.[index] ?? '',
        })
      }
    }
  }
  return { acceptance, correction, duplicates }
}

function extractDisplayName(value: string): string {
  const text = normalizeText(value)
  if (!text) return ''
  if (text.includes(',')) {
    const parts = text.split(',').map((item) => item.trim()).filter(Boolean)
    if (parts.length >= 2) return parts[parts.length - 1]
  }
  return text
}

function buildSalutation(value: string): string {
  const name = extractDisplayName(value)
  return name && name !== UNMATCHED_OU_TEXT && name !== EMPTY_OU_TEXT ? `Hi ${name}` : 'Hi'
}

function renderTemplate(template: string, salutation: string, signatureName: string): string {
  return template
    .replace(/\{salutation\}/g, salutation)
    .replace(/\{signature_name\}/g, signatureName)
}

function buildSubject(
  ou: string,
  stem: string,
  kind: 'receiptPayment' | 'single',
  settings: RaProcessSettings,
): string {
  const display = normalizeText(ou) || UNMATCHED_OU_TEXT
  const pattern =
    kind === 'receiptPayment'
      ? settings.subjectCombinedPattern ?? '{ou}-{stem}{suffix}'
      : settings.subjectPattern ?? '{ou}-{stem}'
  return pattern
    .replace(/\{ou\}/g, display)
    .replace(/\{stem\}/g, stem)
    .replace(/\{suffix\}/g, settings.paymentSuffix ?? '')
}

function buildBody(
  kind: 'receiptPayment' | 'receiptOnly' | 'paymentOnly' | 'single',
  raName: string,
  signatureName: string,
  templates: Record<string, string>,
): string {
  if (kind === 'receiptPayment') {
    return renderTemplate(templates.receipt_payment_template ?? '', buildSalutation(raName), signatureName)
  }
  if (kind === 'receiptOnly') {
    return renderTemplate(templates.receipt_only_template ?? '', buildSalutation(raName), signatureName)
  }
  return renderTemplate(templates.single_template ?? '', buildSalutation(raName), signatureName)
}

function buildEmailHtml(bodyText: string, signatureHtml: string, signatureName: string): string {
  const signature = signatureHtml.trim()
    ? signatureHtml
    : `<div>${escapeHtml(signatureName)}</div>`
  return `<html>
  <body style="font-family:Arial; font-size:10.5pt; color:#000000;">
    <div>${escapeHtml(normalizeText(bodyText)).replace(/\n/g, '<br>')}</div>
    ${signature}
  </body>
</html>`
}

function safeJoinSemicolon(values: Array<string | undefined>): string {
  const cleaned = values.map((item) => normalizeText(item)).filter(Boolean)
  return Array.from(new Set(cleaned)).join(';')
}

function dedupe(values: string[]): string[] {
  return Array.from(new Set(values))
}

async function scanTodayFiles(rootDir: string, recursive: boolean): Promise<string[]> {
  const output: string[] = []
  const today = new Date()
  const todayKey = `${today.getFullYear()}-${today.getMonth() + 1}-${today.getDate()}`
  const walk = async (dir: string) => {
    const entries = await fs.readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (recursive) await walk(full)
        continue
      }
      if (!entry.isFile() || !ALLOWED_EXTS.has(path.extname(entry.name).toLowerCase())) continue
      const stat = await fs.stat(full)
      const modified = stat.mtime
      const key = `${modified.getFullYear()}-${modified.getMonth() + 1}-${modified.getDate()}`
      if (key === todayKey) output.push(full)
    }
  }
  await walk(rootDir)
  return output.sort()
}

function emptyRecord(filePath: string): EmailDraftRecord {
  return {
    recordNo: 0,
    fileName: path.basename(filePath),
    fullPath: filePath,
    modifiedAt: '',
    extension: path.extname(filePath).toLowerCase(),
    fileType: '',
    role: '',
    matchKey: '',
    matchMode: '',
    matched: '否',
    trackingRow: '',
    projectNo: '',
    ou: '',
    ra: '',
    raMail: '',
    ro: '',
    roMail: '',
    ram: '',
    ramMail: '',
    draftStatus: '',
    draftSubject: '',
    to: '',
    cc: '',
    body: '',
    attachmentCount: '',
    dateCheck: '',
    dateType: '',
    fileDate: '',
    trackingDate: '',
  }
}

function buildRecords(
  files: string[],
  mtimes: Map<string, Date>,
  tracking: TrackingData,
  settings: RaProcessSettings,
): EmailDraftRecord[] {
  const rules = settings.classification
  const dateLabels = settings.dateLabels
  const records: EmailDraftRecord[] = []
  for (const filePath of files) {
    const fileName = path.basename(filePath)
    const stem = path.parse(fileName).name
    const { type, key, role } = classifyFile(fileName, rules)
    const record = emptyRecord(filePath)
    record.modifiedAt = (mtimes.get(filePath) ?? new Date())
      .toISOString()
      .replace('T', ' ')
      .slice(0, 19)
    record.fileType = type
    record.role = role
    record.matchKey = key
    record.fileDate =
      ['receipt', 'review', 'correction'].includes(role)
        ? extractFilenameAcceptanceDate(stem)
        : ''
    if (!type) {
      record.draftStatus = '未识别类型'
      records.push(record)
      continue
    }

    let rowData: TrackingRow | undefined
    let correctionMatch: CorrectionMatch | undefined
    if (['receipt', 'payment', 'review', 'preReview'].includes(role)) {
      record.matchMode = settings.matchModeLabels?.acceptance ?? 'Key'
      rowData = tracking.acceptance.get(normalizeText(key).toUpperCase())
    } else if (role === 'correction') {
      record.matchMode = settings.matchModeLabels?.correction ?? 'Code'
      correctionMatch = tracking.correction.get(key)
      rowData = correctionMatch?.rowData
    }

    if (!rowData) {
      record.draftStatus = '未匹配到业务表'
      if (['receipt', 'review', 'correction'].includes(role)) {
        record.dateCheck = '未匹配到业务表'
      }
      records.push(record)
      continue
    }

    record.matched = '是'
    record.trackingRow = String(rowData.excelRow)
    record.projectNo = normalizeText(rowData.projectNo)
    record.ou = normalizeText(rowData.ou)
    record.ra = normalizeText(rowData.ra)
    if (role === 'receipt') {
      record.dateType = dateLabels?.receipt ?? ''
      record.trackingDate = normalizeDateText(rowData.acceptDate)
      applyDateCheck(record, rowData.acceptDate)
    } else if (role === 'review') {
      record.dateType = dateLabels?.review ?? ''
      record.trackingDate = normalizeDateText(rowData.reviewDate)
      applyDateCheck(record, rowData.reviewDate)
    } else if (role === 'preReview') {
      record.dateType = dateLabels?.preReview ?? ''
      record.trackingDate = normalizeText(rowData.preReview)
    } else if (role === 'correction' && correctionMatch) {
      record.dateType = correctionMatch.dateName || dateLabels?.correctionFallback || ''
      record.trackingDate = normalizeDateText(correctionMatch.dateRaw)
      applyDateCheck(record, correctionMatch.dateRaw)
    }
    records.push(record)
  }
  return records
}

function applyDateCheck(record: EmailDraftRecord, trackDate: string): void {
  const { result, note } = compareDates(record.fileDate, normalizeText(trackDate))
  record.dateCheck = note ? `${result}：${note}` : result
}

function fillContacts(
  records: EmailDraftRecord[],
  ouLookup: LookupResult,
  raLookup: LookupResult,
): void {
  for (const record of records) {
    if (record.matched !== '是') continue
    const ouRow = ouLookup.lookup.get(normalizeText(record.ou)) ?? {}
    const raRow = raLookup.lookup.get(normalizeText(record.ra)) ?? {}
    record.ro = normalizeText(ouRow['RO-Payment'])
    record.roMail = normalizeText(ouRow.ROmail)
    record.raMail = normalizeText(raRow.RAmail)
    record.ram = normalizeText(raRow.RAM)
    record.ramMail = normalizeText(raRow.RAMmail)
  }
}

function pickBestRecord(items: EmailDraftRecord[]): EmailDraftRecord {
  return items.find((item) => item.matched === '是') ?? items[0]
}

function subjectOuText(items: EmailDraftRecord[]): string {
  const matched = items.filter((item) => item.matched === '是')
  if (!matched.length) return UNMATCHED_OU_TEXT
  for (const item of matched) {
    if (normalizeText(item.ou)) return item.ou
  }
  return EMPTY_OU_TEXT
}

function buildJobs(
  records: EmailDraftRecord[],
  profile: ToolUserProfile,
  settings: RaProcessSettings,
): EmailDraftJob[] {
  const signatureName = profile.signatureName
  const jobs: EmailDraftJob[] = []
  const groups = new Map<string, EmailDraftRecord[]>()
  for (const record of records) {
    if (record.role !== 'receipt' && record.role !== 'payment') continue
    const key = normalizeText(record.matchKey).toUpperCase() || record.fullPath
    groups.set(key, [...(groups.get(key) ?? []), record])
  }

  for (const items of groups.values()) {
    const receipts = items.filter((item) => item.role === 'receipt')
    const payments = items.filter((item) => item.role === 'payment')
    const draftKind = receipts.length && payments.length
      ? 'receiptPayment'
      : receipts.length
        ? 'receiptOnly'
        : 'paymentOnly'
    const sourceItems = receipts.length && payments.length ? [...receipts, ...payments] : receipts.length ? receipts : payments
    if (!sourceItems.length) continue
    const draftType = receipts.length && payments.length
      ? `${receipts[0].fileType}+${payments[0].fileType}`
      : sourceItems[0].fileType
    const best = pickBestRecord(sourceItems)
    const attachments = dedupe(sourceItems.map((item) => item.fullPath))
    const cc = draftKind === 'receiptOnly'
      ? [best.ramMail]
      : [best.ramMail, best.roMail]
    const subject = buildSubject(
      subjectOuText(sourceItems),
      path.parse(sourceItems[0].fileName).name,
      draftKind === 'receiptPayment' ? 'receiptPayment' : 'single',
      settings,
    )
    jobs.push({
      type: draftType,
      subject,
      to: normalizeText(best.raMail),
      cc: safeJoinSemicolon(cc),
      body: buildBody(draftKind, best.ra, signatureName, profile.emailTemplates),
      status: '待创建 Outlook 草稿',
      attachments,
    })
  }

  for (const record of records) {
    if (!['correction', 'review', 'preReview'].includes(record.role)) continue
    jobs.push({
      type: record.fileType,
      subject: buildSubject(
        subjectOuText([record]),
        path.parse(record.fileName).name,
        'single',
        settings,
      ),
      to: normalizeText(record.raMail),
      cc: safeJoinSemicolon([record.ramMail]),
      body: buildBody('single', record.ra, signatureName, profile.emailTemplates),
      status: '待创建 Outlook 草稿',
      attachments: [record.fullPath],
    })
  }
  return jobs
}

function encodeHeader(value: string): string {
  return `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

async function buildEml(
  job: EmailDraftJob,
  signatureHtml: string,
  signatureName: string,
): Promise<string> {
  const boundary = `----mytoolbox-${Date.now()}-${Math.random().toString(16).slice(2)}`
  const bodyHtml = buildEmailHtml(job.body, signatureHtml, signatureName)
  const lines: string[] = [
    'MIME-Version: 1.0',
    `From: ${encodeHeader('本地草稿（未发送）')} <draft@localhost>`,
  ]
  if (job.to) lines.push(`To: ${job.to}`)
  if (job.cc) lines.push(`Cc: ${job.cc}`)
  lines.push(`Subject: ${encodeHeader(job.subject)}`)
  lines.push(`Content-Type: multipart/mixed; boundary="${boundary}"`)
  lines.push('')
  lines.push(`--${boundary}`)
  lines.push('Content-Type: text/html; charset="utf-8"')
  lines.push('Content-Transfer-Encoding: base64')
  lines.push('')
  lines.push(Buffer.from(bodyHtml, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n'))

  for (const attachment of job.attachments) {
    const fileName = path.basename(attachment)
    const content = Buffer.from(await fs.readFile(attachment)).toString('base64')
    lines.push(`--${boundary}`)
    lines.push(`Content-Type: application/octet-stream; name="${encodeHeader(fileName)}"`)
    lines.push('Content-Transfer-Encoding: base64')
    lines.push(`Content-Disposition: attachment; filename="${encodeHeader(fileName)}"`)
    lines.push('')
    lines.push(content.replace(/(.{76})/g, '$1\r\n'))
  }
  lines.push(`--${boundary}--`)
  return lines.join('\r\n')
}

function sanitizeFileName(value: string): string {
  return value.replace(/[<>:"/\\|?*]/g, '_').slice(0, 80)
}

function recordToRow(record: EmailDraftRecord): string[] {
  return [
    String(record.recordNo),
    record.fileName,
    record.fullPath,
    record.extension,
    record.fileType,
    record.matchKey,
    record.draftStatus,
    record.dateCheck,
    record.dateType,
    record.fileDate,
    record.trackingDate,
    record.matchMode,
    record.matched,
    record.trackingRow,
    record.projectNo,
    record.ou,
    record.ra,
    record.raMail,
    record.ro,
    record.roMail,
    record.ram,
    record.ramMail,
    record.draftSubject,
    record.to,
    record.cc,
    record.body,
    record.attachmentCount,
    record.modifiedAt,
  ]
}

const EXPORT_BUTTON = "xpath=//button[contains(@class,'n-button') and .//span[normalize-space()='导出']]"

function requireTrackingUrl(value: string): string {
  if (!value) throw new Error('config.json 缺少 site.ra_process_tracking_url')
  return value
}

async function downloadTrackingTable(
  profile: ToolUserProfile,
  targetUrl: string,
  trackingFileName: string,
  log: (message: string) => void,
): Promise<string> {
  const targetDir = path.dirname(profile.submissionTrackerPath)
  await fs.mkdir(targetDir, { recursive: true })
  const context = await launchChrome(profile, log)
  try {
    const page = context.pages()[0] ?? (await context.newPage())
    log('打开业务报表页面…')
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60000 })
    const ok = await waitForUrlContains(page, '/home/desktop', 15000, 120000, log)
    if (!ok) throw new Error('SSO 超时：当前 URL 仍未包含 /home/desktop')
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60000 })
    await dismissBlockingOverlay(page)
    const exportButton = page.locator(EXPORT_BUTTON).first()
    await exportButton.waitFor({ state: 'visible', timeout: 40000 })
    log('已进入业务报表页面，点击导出…')
    const downloadPromise = page.waitForEvent('download', { timeout: 300000 })
    try {
      await exportButton.click({ timeout: 3000 })
    } catch {
      await exportButton.evaluate((element) => (element as HTMLElement).click())
    }
    const download = await downloadPromise
    const suggested = download.suggestedFilename() || `${trackingFileName}.xlsx`
    const ext = path.extname(suggested) || '.xlsx'
    const target = localTarget(targetDir, `${trackingFileName}${ext}`)
    await atomicSave(target, file => download.saveAs(file))
    log(`业务报表已下载：${target}`)
    return target
  } finally {
    await context.close().catch(() => undefined)
  }
}

export async function runEmailDraft(
  options: EmailDraftOptions,
  log: (message: string) => void = () => undefined,
  onStage: (stage: string) => void = () => undefined,
  signal?: AbortSignal,
  previous?: EmailDraftRunResult,
): Promise<EmailDraftRunResult> {
  onStage('download')
  const config = loadToolConfig()
  const ra = requireRaProcessSettings()
  const profile = config.profile
  const signatureName = options.signatureName?.trim() || profile.signatureName
  const trackingPath =
    options.downloadTracking !== false
      ? await downloadTrackingTable(
          profile,
          requireTrackingUrl(config.raProcessTrackingUrl),
          ra.trackingFileName,
          log,
        )
      : options.trackingPath || profile.submissionTrackerPath
  const lookupPath = options.lookupPath || profile.peopleMappingPath
  const todayFolder = options.todayFolder || profile.todayFileFolder
  const outputDir = options.outputDir || profile.todayFileFolder

  signal?.throwIfAborted()
  onStage('read')
  const tracking = await loadTrackingTable(trackingPath, ra)
  const ouLookup = await loadLookupTable(
    lookupPath,
    ra.columns.lookup.ouSheet,
    ra.columns.lookup.ouKey,
    ra.columns.lookup.ouValues,
  )
  const raLookup = await loadLookupTable(
    lookupPath,
    ra.columns.lookup.raSheet,
    ra.columns.lookup.raKey,
    ra.columns.lookup.raValues,
  )

  signal?.throwIfAborted()
  onStage('scan')
  const files = await scanTodayFiles(todayFolder, options.recursive)
  if (!files.length) {
    throw new Error('未找到修改日期为今天的 PDF / DOCX 文件')
  }
  const mtimes = new Map<string, Date>()
  for (const file of files) mtimes.set(file, (await fs.stat(file)).mtime)

  signal?.throwIfAborted()
  onStage('match')
  const records = buildRecords(files, mtimes, tracking, ra)
  fillContacts(records, ouLookup, raLookup)
  const jobs = buildJobs(records, profile, ra)

  const identity = (job: EmailDraftJob) => JSON.stringify([job.type, job.subject, job.to, job.cc, job.body, job.attachments])
  const prior = new Map(previous?.jobs.map(job => [identity(job), job]))
  if (previous && (prior.size !== jobs.length || jobs.some(job => !prior.has(identity(job))))) {
    throw new Error('文件或联系人已变化，重试已中止')
  }
  const warnings: string[] = []
  if (tracking.duplicates.length) {
    warnings.push(`业务表重复受理号：${Array.from(new Set(tracking.duplicates)).join(', ')}`)
  }
  if (ouLookup.duplicates.length) {
    warnings.push(`关系表重复 OU：${Array.from(new Set(ouLookup.duplicates)).join(', ')}`)
  }
  if (raLookup.duplicates.length) {
    warnings.push(`关系表重复 RA：${Array.from(new Set(raLookup.duplicates)).join(', ')}`)
  }

  await fs.mkdir(outputDir, { recursive: true })
  const byPath = new Map<string, EmailDraftJob>()
  const emlFiles: string[] = []
  for (const job of jobs) {
    for (const attachment of job.attachments) byPath.set(attachment, job)
  }

  if (options.createOutlookDrafts !== false) {
    onStage('draft')
    signal?.throwIfAborted()
    const candidates = jobs.filter((job) => {
      const old = prior.get(identity(job))
      if (old?.status.includes('已创建')) {
        job.status = old.status
        return false
      }
      const missing = job.attachments.filter((item) => !existsSync(item))
      if (missing.length) {
        job.status = `草稿未创建：附件不存在（${path.basename(missing[0])}）`
        return false
      }
      return true
    })
    const results = await createOutlookDrafts(
      candidates.map((job) => ({
        to: job.to,
        cc: job.cc,
        subject: job.subject,
        html: buildEmailHtml(job.body, profile.signatureHtml, signatureName),
        attachments: job.attachments,
      })),
      log,
    )
    candidates.forEach((job, index) => {
      const result = results[index]
      job.status = result?.ok ? (job.to ? '已创建 Outlook 草稿' : 'To缺失但已创建草稿') : result?.message ?? '草稿创建失败'
    })
  } else {
    for (const job of jobs) job.status = '未启用 Outlook 草稿'
  }

  signal?.throwIfAborted()
  if (options.exportEmlBackup) {
    onStage('draft')
    for (const job of jobs) {
      signal?.throwIfAborted()
      const old = prior.get(identity(job))
      if (old?.emlPath && existsSync(old.emlPath)) {
        job.emlPath = old.emlPath
        emlFiles.push(old.emlPath)
        continue
      }
      if (!job.attachments.every((item) => existsSync(item))) continue
      const emlPath = path.join(
        outputDir,
        `草稿_${String(emlFiles.length + 1).padStart(3, '0')}_${sanitizeFileName(job.subject)}.eml`,
      )
      const eml = await buildEml(job, profile.signatureHtml, signatureName)
      await atomicSave(emlPath, file => fs.writeFile(file, eml, 'utf8'))
      job.emlPath = emlPath
      emlFiles.push(emlPath)
    }
  }

  for (let index = 0; index < records.length; index += 1) {
    const record = records[index]
    record.recordNo = index + 1
    const job = byPath.get(record.fullPath)
    if (!job) continue
    record.draftStatus = job.status
    record.draftSubject = job.subject
    record.to = job.to
    record.cc = job.cc
    record.body = job.body
    record.attachmentCount = String(job.attachments.length)
  }

  signal?.throwIfAborted()
  onStage('writeback')
  const today = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  const stamp = `${today.getFullYear()}${pad(today.getMonth() + 1)}${pad(today.getDate())}`
  const outputPath = localTarget(
    outputDir,
    ra.outputFilePattern.replace('{date}', stamp),
  )
  const workbook = new Workbook()
  const sheet = workbook.addWorksheet('汇总')
  sheet.addRow(ra.summaryHeaders)
  sheet.getRow(1).font = { bold: true }
  for (const record of records) sheet.addRow(recordToRow(record))
  sheet.views = [{ state: 'frozen', xSplit: 6, ySplit: 1 }]
  const displayLength = (value: string) => Array.from(value).reduce((total, char) => total + (char.codePointAt(0)! > 127 ? 2 : 1), 0)
  ra.summaryHeaders.forEach((header, index) => {
    let maxLength = displayLength(header)
    for (const record of records) {
      const value = recordToRow(record)[index] ?? ''
      for (const line of String(value).split(/\r?\n/)) {
        maxLength = Math.max(maxLength, displayLength(line))
      }
    }
    sheet.getColumn(index + 1).width = Math.min(Math.max(maxLength + 2, 8), 45)
  })
  const highlight = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFFFF2CC' } }
  for (let row = 2; row <= sheet.rowCount; row += 1) {
    for (const column of [7, 8]) {
      sheet.getCell(row, column).fill = highlight
    }
  }
  await atomicSave(outputPath, file => workbook.xlsx.writeFile(file), existsSync(outputPath))

  onStage('done')
  return {
    records,
    jobs,
    outputExcelPath: outputPath,
    emlFiles,
    warnings,
    stats: {
      records: records.length,
      jobs: jobs.length,
      created: jobs.filter((job) => job.status.includes('已创建')).length,
      skipped: jobs.filter((job) => !job.status.includes('已创建')).length,
    },
  }
}
