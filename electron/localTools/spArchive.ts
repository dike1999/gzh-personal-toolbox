import { atomicSave, localTarget } from './output'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Page, BrowserContext } from 'playwright-core'
import type { Worksheet } from 'exceljs'
import type {
  SpArchiveItemResult,
  SpArchiveOptions,
  SpArchivePreview,
  SpArchiveRunResult,
  SpArchiveRow,
  SpArchiveStats,
} from '../../src/shared/types'
import { loadToolConfig, requireRaProcessSettings } from './config'
import { loadSheet, readColumn, uniqueOutputPath } from './excel'
import { needsSpUploadReview, processSpUploads, readSpUploadNames, SP_UPLOAD_SUCCESS, type ProjectUploadFile } from './spUpload'
import {
  dismissBlockingOverlay,
  launchChrome,
  sanitizeStatusText,
  sleep,
  waitForUrlContains,
} from './browser'

const WAIT_TIMEOUT = 20000
const SSO_INITIAL_WAIT = 10000
const SSO_TIMEOUT = 90000
const SSO_SUCCESS_KEYWORD = '/home/desktop'
const UPLOAD_TIMEOUT = 300000
const UPLOAD_FILENAME_MAX_BYTES = 64
const UPLOAD_FILENAME_INCLUDE_EXTENSION = false
const UPLOAD_FAILURE_KEYWORDS = ['上传失败', '处理失败', '失败', '发生错误', '上传错误', '取消上传', '上传超时', 'failed', 'error', 'cancelled', 'canceled', 'timeout']

const SEARCH_INPUT = "xpath=//input[@placeholder='请输入项目名称/产品名称/项目编号']"
const SEARCH_BUTTON = "xpath=//button[.//span[normalize-space()='搜索'] or normalize-space()='搜索']"
const OPEN_PROJECT_FOLDER = "xpath=//span[@class='n-button__content' and normalize-space()='打开项目文件夹']"
const UPLOAD_BUTTON = 'css=button.upload[data-action="upload"]'
const UPLOAD_DIALOG = 'css=div.dialog-file-upload'
const UPLOAD_FILE_INPUT = 'css=input[type="file"]'
const UPLOAD_START_BUTTON = 'css=button.upload-box-stop-change'

type LogFn = (message: string) => void

function resolvePath(value: string): string {
  if (!value) return ''
  if (value.startsWith('~')) return path.join(process.env.HOME ?? process.env.USERPROFILE ?? '', value.slice(1))
  return path.resolve(value)
}

function fiscalYearLabel(target = new Date()): string {
  const year = target.getMonth() + 1 >= 5 ? target.getFullYear() + 1 : target.getFullYear()
  return `FY${year}`
}

async function uniqueTargetPath(dir: string, fileName: string): Promise<string> {
  await fs.mkdir(dir, { recursive: true })
  const ext = path.extname(fileName)
  const stem = path.basename(fileName, ext)
  const candidate = path.join(dir, fileName)
  try {
    await fs.access(candidate)
  } catch {
    return candidate
  }
  const timestamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\..+$/, '')
    .replace('T', '_')
  for (let index = 0; index < 1000; index += 1) {
    const suffix = index === 0 ? '' : `_${index}`
    const target = path.join(dir, `${stem}_${timestamp}${suffix}${ext}`)
    try {
      await fs.access(target)
    } catch {
      return target
    }
  }
  throw new Error('同名文件过多，无法生成目标文件名')
}

export async function previewArchive(excelPath: string): Promise<SpArchivePreview> {
  const ra = requireRaProcessSettings()
  const data = await loadSheet(excelPath)
  const rows: SpArchiveRow[] = data.rows
    .map(({ row, values }) => ({
      row,
      project: readColumn(values, data.headerMap, ra.columns.project),
      path: readColumn(values, data.headerMap, ra.columns.path),
      type: readColumn(values, data.headerMap, ra.columns.type),
      dest: readColumn(values, data.headerMap, ra.columns.dest),
    }))
    .filter((item) => item.project || item.path || item.type)
  return { sheetName: data.sheetName, headers: data.headers, rows }
}

function ensureColumn(sheet: Worksheet, headerMap: Map<string, number>, name: string): number {
  const existing = headerMap.get(name)
  if (existing) return existing
  const column = sheet.columnCount + 1
  sheet.getCell(1, column).value = name
  headerMap.set(name, column)
  return column
}

function xpathLiteral(text: string): string {
  if (!text.includes('"')) return `"${text}"`
  return `concat(${text.split('"').map((part) => `"${part}"`).join(', \'"\', ')})`
}

function textContainsAny(text: string, keywords: string[]): boolean {
  const lower = text.toLowerCase()
  return keywords.some((keyword) => lower.includes(keyword.toLowerCase()))
}

function filenameBytes(text: string): number {
  let total = 0
  for (const char of text) total += char.codePointAt(0)! <= 127 ? 1 : 2
  return total
}

function filenameLengthInfo(filePath: string): { name: string; bytes: number } {
  const parsed = path.parse(filePath)
  const name = UPLOAD_FILENAME_INCLUDE_EXTENSION ? parsed.base : parsed.name
  return { name, bytes: filenameBytes(name) }
}

function uploadFileName(filePath: string): string {
  const info = filenameLengthInfo(filePath)
  if (info.bytes <= UPLOAD_FILENAME_MAX_BYTES) {
    return path.basename(filePath)
  }
  const parsed = path.parse(filePath)
  const lastDash = parsed.name.lastIndexOf('-')
  const previousDash = lastDash > 0 ? parsed.name.lastIndexOf('-', lastDash - 1) : -1
  if (lastDash <= 0 || previousDash <= 0) {
    throw new Error(`文件名超过长度限制，但不符合“前缀-产品名称-后缀”格式：${parsed.base}`)
  }
  const prefix = parsed.name.slice(0, previousDash)
  const last = parsed.name.slice(lastDash + 1)
  const newStem = `${prefix}-${last}`
  const newName = `${newStem}${parsed.ext}`
  const newBytes = filenameBytes(UPLOAD_FILENAME_INCLUDE_EXTENSION ? newName : newStem)
  if (newBytes > UPLOAD_FILENAME_MAX_BYTES) {
    throw new Error(`文件名缩短后仍超过 ${UPLOAD_FILENAME_MAX_BYTES} 字节：${newName}`)
  }
  return newName
}

async function waitForProjectList(page: Page, log: LogFn): Promise<void> {
  await page.waitForSelector(SEARCH_INPUT, { timeout: WAIT_TIMEOUT })
  log('项目列表页已准备好')
}

async function switchListFilters(page: Page): Promise<void> {
  for (const label of ['全部', 'Overall']) {
    try {
      const item = page.locator(`xpath=//*[normalize-space()="${label}"]`).first()
      if (await item.isVisible()) {
        await item.click({ timeout: 1000 })
        await sleep(300)
      }
    } catch {
      // best effort, same as original
    }
  }
}

async function waitForSearchResult(
  page: Page,
  projectNo: string,
  log: LogFn,
  timeout = WAIT_TIMEOUT,
): Promise<void> {
  const started = Date.now()
  const resultSpan = page.locator(
    `xpath=//span[normalize-space()=${xpathLiteral(projectNo)} and contains(@style,'cursor: pointer')]`,
  )
  while (Date.now() - started < timeout) {
    try {
      const count = await resultSpan.count()
      for (let index = 0; index < count; index += 1) {
        if (await resultSpan.nth(index).isVisible()) {
          log(`已检测到项目编号 ${projectNo} 的搜索结果`)
          return
        }
      }
      if ((await page.locator('body').innerText()).includes(projectNo)) {
        log(`已检测到项目编号 ${projectNo} 的搜索结果`)
        return
      }
    } catch {
      // retry
    }
    await sleep(300)
  }
  throw new Error(`等待项目编号 ${projectNo} 搜索结果超时`)
}

async function searchProject(page: Page, projectNo: string, log: LogFn): Promise<void> {
  await dismissBlockingOverlay(page)
  const input = page.locator(SEARCH_INPUT).first()
  await input.waitFor({ state: 'visible', timeout: WAIT_TIMEOUT })
  await input.scrollIntoViewIfNeeded()
  await input.fill('')
  await input.fill(projectNo)
  log(`已输入项目编号：${projectNo}`)
  const search = page.locator(SEARCH_BUTTON).first()
  try {
    await search.click({ timeout: 3000 })
  } catch {
    await search.evaluate((element) => (element as HTMLElement).click())
  }
  log('已点击【搜索】')
  await waitForSearchResult(page, projectNo, log)
}

async function clickProjectResult(context: BrowserContext, page: Page, projectNo: string): Promise<Page> {
  const result = page
    .locator(`xpath=//span[normalize-space()=${xpathLiteral(projectNo)} and contains(@style,'cursor: pointer')]`)
    .first()
  await result.waitFor({ state: 'visible', timeout: WAIT_TIMEOUT })
  await result.scrollIntoViewIfNeeded()
  const newPagePromise = context.waitForEvent('page', { timeout: 5000 }).catch(() => null)
  try {
    await result.click({ timeout: 3000 })
  } catch {
    await result.evaluate((element) => (element as HTMLElement).click())
  }
  const newPage = await newPagePromise
  if (newPage) {
    await newPage.waitForLoadState('domcontentloaded')
    return newPage
  }
  return page
}

async function openProjectFolder(context: BrowserContext, page: Page): Promise<Page> {
  const button = page.locator(OPEN_PROJECT_FOLDER).first()
  await button.waitFor({ state: 'visible', timeout: WAIT_TIMEOUT })
  const newPagePromise = context.waitForEvent('page', { timeout: 5000 }).catch(() => null)
  try {
    await button.click({ timeout: 3000 })
  } catch {
    await button.evaluate((element) => (element as HTMLElement).click())
  }
  const newPage = await newPagePromise
  if (newPage) {
    await newPage.waitForLoadState('domcontentloaded')
    return newPage
  }
  return page
}

async function waitForUploadDialog(page: Page, log: LogFn): Promise<void> {
  try {
    await page.waitForSelector(UPLOAD_DIALOG, { state: 'visible', timeout: 3000 })
    return
  } catch {
    const button = page.locator(UPLOAD_BUTTON).first()
    await button.waitFor({ state: 'visible', timeout: WAIT_TIMEOUT })
    try {
      await button.click({ timeout: 3000 })
    } catch {
      await button.evaluate((element) => (element as HTMLElement).click())
    }
    log('已点击上传按钮')
    await page.waitForSelector(UPLOAD_DIALOG, { state: 'visible', timeout: 10000 })
  }
}

async function waitForUploadToSettle(page: Page, expectedNames: string[], signal?: AbortSignal): Promise<void> {
  const started = Date.now()
  let dialogAbsent = 0
  let namesAbsent = 0
  const required = 5
  while (Date.now() - started < UPLOAD_TIMEOUT) {
    signal?.throwIfAborted()
    const dialog = page.locator(UPLOAD_DIALOG)
    const visible = (await dialog.count()) > 0 && (await dialog.first().isVisible())
    if (!visible) {
      dialogAbsent += 1
      if (dialogAbsent >= required) return
      await sleep(1000)
      continue
    }
    dialogAbsent = 0
    let text = ''
    try {
      text = await dialog.first().innerText({ timeout: 1000 })
    } catch {
      await sleep(1000)
      continue
    }
    if (textContainsAny(text, UPLOAD_FAILURE_KEYWORDS)) {
      throw new Error('上传弹窗提示失败，需核对实际结果')
    }
    const pending = expectedNames.filter((name) => text.includes(name))
    if (!pending.length) {
      namesAbsent += 1
      if (namesAbsent >= required) return
    } else {
      namesAbsent = 0
    }
    await sleep(1000)
  }
  throw new Error('等待上传状态超时')
}

async function waitForFilesInDialog(page: Page, expectedNames: string[], signal?: AbortSignal): Promise<boolean> {
  const started = Date.now()
  const dialog = page.locator(UPLOAD_DIALOG).first()
  while (Date.now() - started < 30000) {
    signal?.throwIfAborted()
    try {
      if (!await dialog.isVisible()) return false
      const text = await dialog.innerText({ timeout: 1000 })
      if (expectedNames.every((name) => text.includes(name))) return true
    } catch {
      // dialog may be re-rendering
    }
    await sleep(300)
  }
  throw new Error('文件未在上传弹窗中出现')
}

async function uploadFilesToCurrentFolder(
  page: Page, files: ProjectUploadFile[], log: LogFn, onSubmit: () => void, signal?: AbortSignal,
): Promise<void> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ra_upload_'))
  const uploadPaths: string[] = []
  try {
    for (const { path: sourcePath, name } of files) {
      signal?.throwIfAborted()
      if (!(await fs.stat(sourcePath)).isFile()) throw new Error('上传路径不是文件')
      let uploadPath = sourcePath
      if (name !== path.basename(sourcePath)) {
        uploadPath = path.join(tempDir, name)
        await fs.copyFile(sourcePath, uploadPath, fs.constants.COPYFILE_EXCL)
      }
      uploadPaths.push(uploadPath)
    }
    const expectedNames = files.map(file => file.name)
    await waitForUploadDialog(page, log)
    const input = page.locator(UPLOAD_FILE_INPUT).first()
    await input.waitFor({ state: 'attached', timeout: WAIT_TIMEOUT })
    signal?.throwIfAborted()
    onSubmit()
    await input.setInputFiles(uploadPaths)
    log(`已选择 ${files.length} 个上传文件，等待远端核对`)
    await sleep(500)
    if (await waitForFilesInDialog(page, expectedNames, signal)) {
      const start = page.locator(UPLOAD_START_BUTTON).first()
      signal?.throwIfAborted()
      try {
        if (await start.isVisible()) {
          await start.click({ timeout: 2000 })
          log('已点击上传开始按钮')
        }
      } catch {
        log('未确认开始按钮状态，将核对远端列表')
      }
    }
    // The queue closing is only a cue to inspect the file list, not a receipt.
    await waitForUploadToSettle(page, expectedNames, signal)
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true })
  }
}

async function uploadProjects(
  rows: SpArchiveRow[],
  prior: ReadonlyMap<number, SpArchiveItemResult>,
  profile: ReturnType<typeof loadToolConfig>['profile'],
  targetUrl: string,
  log: LogFn,
  onStage?: (stage: string) => void,
  signal?: AbortSignal,
): Promise<Map<number, string>> {
  const status = new Map<number, string>()
  const projectMap = new Map<string, ProjectUploadFile[]>()
  for (const row of rows) {
    signal?.throwIfAborted()
    const priorStatus = prior.get(row.row)?.uploadStatus
    if (priorStatus && needsSpUploadReview(priorStatus)) status.set(row.row, priorStatus)
    if (!row.project) {
      if (!status.has(row.row)) status.set(row.row, '失败：项目编号为空')
      continue
    }
    if (!row.path) {
      if (!status.has(row.row)) status.set(row.row, '失败：完整路径为空')
      continue
    }
    const resolved = resolvePath(row.path)
    if (!needsSpUploadReview(priorStatus) && !await fs.access(resolved).then(() => true, () => false)) {
      status.set(row.row, '失败：文件不存在')
      continue
    }
    let name: string
    try {
      name = uploadFileName(resolved)
    } catch {
      if (!status.has(row.row)) status.set(row.row, '失败：上传文件名不符合要求')
      continue
    }
    const files = projectMap.get(row.project) ?? []
    files.push({ row: row.row, path: resolved, name, priorStatus })
    projectMap.set(row.project, files)
  }
  if (!projectMap.size) {
    log('没有可上传的项目')
    return status
  }

  let context: BrowserContext | null = null
  try {
    onStage?.('browser')
    context = await launchChrome(profile, log)
    const listPage = context.pages()[0] ?? (await context.newPage())
    log('打开项目列表页面…')
    await listPage.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60000 })
    const ok = await waitForUrlContains(
      listPage,
      SSO_SUCCESS_KEYWORD,
      SSO_INITIAL_WAIT,
      SSO_TIMEOUT,
      log,
    )
    if (!ok) throw new Error('SSO 超时：当前 URL 仍未包含 /home/desktop')
    await listPage.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60000 })
    await waitForProjectList(listPage, log)
    await dismissBlockingOverlay(listPage)

    const total = projectMap.size
    let index = 0
    for (const [projectNo, files] of projectMap) {
      signal?.throwIfAborted()
      index += 1
      onStage?.('upload')
      log(`开始处理 ${index}/${total} 项目编号：${projectNo}（文件数 ${files.length}）`)
      try {
        await listPage.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60000 })
        await waitForProjectList(listPage, log)
        await dismissBlockingOverlay(listPage)
        await switchListFilters(listPage)
        await searchProject(listPage, projectNo, log)
        const detailPage = await clickProjectResult(context, listPage, projectNo)
        const folderPage = await openProjectFolder(context, detailPage)
        await folderPage.waitForSelector(UPLOAD_BUTTON, { state: 'visible', timeout: WAIT_TIMEOUT })
        log('已进入项目文件管理页')
        const names = files.map(file => file.name)
        const results = await processSpUploads(
          files,
          () => readSpUploadNames(folderPage, names),
          (queue, onSubmit) => uploadFilesToCurrentFolder(folderPage, queue, log, onSubmit, signal),
          signal,
        )
        for (const [row, value] of results) status.set(row, value)
        const confirmed = [...results.values()].filter(value => value === SP_UPLOAD_SUCCESS).length
        log(`远端已确认 ${confirmed} 个文件，其余请查看逐行状态`)
      } catch (error) {
        signal?.throwIfAborted()
        const reason = sanitizeStatusText(error)
        log(`项目编号 ${projectNo} 处理失败：${reason}`)
        for (const { row } of files) if (!status.has(row)) status.set(row, `失败：${reason}`)
      } finally {
        for (const page of context.pages()) {
          if (page !== listPage) await page.close().catch(() => undefined)
        }
      }
    }
  } catch (error) {
    const reason = sanitizeStatusText(error)
    log(`上传流程中断：${reason}`)
    for (const files of projectMap.values()) {
      for (const { row } of files) {
        if (!status.has(row)) status.set(row, `失败：${reason}`)
      }
    }
  } finally {
    if (context) await context.close().catch(() => undefined)
  }
  return status
}

export async function runArchive(
  options: SpArchiveOptions,
  log: LogFn = () => undefined,
  onStage: (stage: string) => void = () => undefined,
  signal?: AbortSignal,
  previous?: SpArchiveRunResult,
): Promise<SpArchiveRunResult> {
  onStage('read')
  const config = loadToolConfig()
  const ra = requireRaProcessSettings()
  const profile = config.profile
  const data = await loadSheet(options.excelPath)
  const rows: SpArchiveRow[] = data.rows
    .map(({ row, values }) => ({
      row,
      project: readColumn(values, data.headerMap, ra.columns.project),
      path: readColumn(values, data.headerMap, ra.columns.path),
      type: readColumn(values, data.headerMap, ra.columns.type),
      dest: readColumn(values, data.headerMap, ra.columns.dest),
    }))
    .filter((item) => item.project || item.path || item.type)

  const archiveBase = resolvePath(options.archiveBase || profile.archiveBasePrefix)
  const company = (options.companyFolder || profile.archiveCompanyFolder).trim()
  const baseDir = localTarget(archiveBase, `${fiscalYearLabel()}${ra.fiscalYearSuffix}`, company)
  const stats: SpArchiveStats = {
    archived: 0,
    skipped: 0,
    failed: 0,
    noArchive: 0,
    uploadPlanned: 0,
    uploadSkipped: 0,
    uploadPending: 0,
  }
  const prior = new Map(previous?.items.map(item => [item.row, item]))
  if (previous && (prior.size !== rows.length || rows.some(row => {
    const old = prior.get(row.row)
    return old?.project !== row.project || old.sourcePath !== row.path || old.fileType !== row.type
  }))) throw new Error('汇总内容已变更，请重新预览')
  signal?.throwIfAborted()
  const archiveResults = new Map<number, { dest: string; status: string }>()

  if (options.enableArchive !== false) {
    onStage('archive')
    log('')
    log('========== 第一步：存档 ==========')
    for (const row of rows) {
      signal?.throwIfAborted()
      const priorItem = prior.get(row.row)
      if (priorItem && !priorItem.status.startsWith('存档失败')) {
        archiveResults.set(row.row, { dest: priorItem.dest, status: priorItem.status })
        stats.skipped++
        continue
      }
      const folderName = ra.archiveFolderMap[row.type]
      if (!folderName) {
        archiveResults.set(row.row, { dest: '', status: '无需存档' })
        stats.noArchive += 1
        log(`第 ${row.row} 行文件类型【${row.type}】无需存档`)
        continue
      }
      if (row.dest) {
        try {
          await fs.access(resolvePath(row.dest))
          archiveResults.set(row.row, { dest: row.dest, status: '已存档（本次跳过）' })
          stats.skipped += 1
          log(`第 ${row.row} 行已存档，跳过`)
          continue
        } catch {
          // destination missing, archive again
        }
      }
      try {
        const source = resolvePath(row.path)
        await fs.access(source)
        const dest = await uniqueTargetPath(localTarget(baseDir, folderName), path.basename(source))
        await fs.copyFile(source, dest, fs.constants.COPYFILE_EXCL)
        archiveResults.set(row.row, { dest, status: '已存档' })
        stats.archived += 1
        log(`已存档：${path.basename(source)} -> ${dest}`)
      } catch (error) {
        const status = `存档失败：${sanitizeStatusText(error)}`
        archiveResults.set(row.row, { dest: '', status })
        stats.failed += 1
        log(`第 ${row.row} 行${status}`)
      }
    }
  } else {
    for (const row of rows) archiveResults.set(row.row, { dest: row.dest, status: '未启用存档' })
  }

  let uploadStatus = new Map<number, string>()
  if (options.enableUpload !== false) {
    const url = URL.canParse(config.raProcessProjectUrl) ? new URL(config.raProcessProjectUrl) : null
    if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
      throw new Error('请在应用配置中设置有效的项目列表地址')
    }
    log('')
    log('========== 第二步：上传 ==========')
    signal?.throwIfAborted()
    uploadStatus = await uploadProjects(
      rows.filter(row => {
        const last = prior.get(row.row)?.uploadStatus
        return !previous || last?.startsWith('失败') || needsSpUploadReview(last)
      }),
      prior,
      profile,
      url.href,
      log,
      onStage,
      signal,
    )
    signal?.throwIfAborted()
  } else {
    for (const row of rows) uploadStatus.set(row.row, '未启用上传')
  }

  const items: SpArchiveItemResult[] = rows.map((row) => {
    const archive = archiveResults.get(row.row) ?? { dest: row.dest, status: '未处理' }
    const upload = uploadStatus.get(row.row) ?? prior.get(row.row)?.uploadStatus ?? '未处理'
    if (upload === SP_UPLOAD_SUCCESS) stats.uploadPlanned += 1
    else if (needsSpUploadReview(upload)) stats.uploadPending += 1
    else stats.uploadSkipped += 1
    return {
      row: row.row,
      project: row.project,
      fileType: row.type,
      sourcePath: row.path,
      dest: archive.dest,
      status: archive.status,
      uploadStatus: upload,
    }
  })

  const colUpload = ensureColumn(data.sheet, data.headerMap, ra.columns.upload)
  const colDest = ensureColumn(data.sheet, data.headerMap, ra.columns.dest)
  const colArchive = ensureColumn(data.sheet, data.headerMap, ra.columns.archive)
  const colExec = ensureColumn(data.sheet, data.headerMap, ra.columns.exec)
  for (const item of items) {
    data.sheet.getCell(item.row, colUpload).value = item.uploadStatus
    data.sheet.getCell(item.row, colDest).value = item.dest
    data.sheet.getCell(item.row, colArchive).value = item.status
    if (item.status !== '已存档（本次跳过）' && item.status !== '无需存档') {
      data.sheet.getCell(item.row, colExec).value = item.status
    }
  }
  data.sheet.getColumn(colArchive).width = 20
  data.sheet.getColumn(colUpload).width = 30
  data.sheet.getColumn(colDest).width = 40
  const highlight = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFFFF2CC' } }
  for (let row = 2; row <= data.sheet.rowCount; row += 1) {
    for (const column of [colArchive, colUpload]) {
      const cell = data.sheet.getCell(row, column)
      cell.fill = highlight
      cell.font = { ...cell.font, bold: true }
    }
  }

  signal?.throwIfAborted()
  onStage('writeback')
  const outputExcelPath = options.writeBack
    ? options.excelPath
    : uniqueOutputPath(options.excelPath, '_执行结果')
  await atomicSave(outputExcelPath, file => data.workbook.xlsx.writeFile(file), options.writeBack)

  const planMap = new Map<string, { rows: number[]; files: string[] }>()
  for (const item of items) {
    if (item.uploadStatus !== SP_UPLOAD_SUCCESS) continue
    const entry = planMap.get(item.project) ?? { rows: [], files: [] }
    if (!entry.rows.includes(item.row)) entry.rows.push(item.row)
    if (!entry.files.includes(item.sourcePath)) entry.files.push(item.sourcePath)
    planMap.set(item.project, entry)
  }
  const uploadPlan = Array.from(planMap.entries()).map(([project, value]) => ({
    project,
    rows: value.rows,
    files: value.files,
  }))

  onStage('done')
  return { items, stats, outputExcelPath, uploadPlan }
}
