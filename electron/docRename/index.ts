import { allowedAnyFile, allowedFile, allowedFolder, grantFile, grantFolder, handle } from '../access'
import { moveDocument } from '../rename/service'
import { promises as fs } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import path from 'node:path'
import { BrowserWindow, dialog, shell } from 'electron'
import { Workbook } from 'exceljs'
import { dialogDefaultPath, rememberDialogDir } from '../dialogDir'
import type {
  RenameItemResult,
  DocRenameFileInfo,
  DocRenamePageCheck,
  DocRenamePickResult,
  DocRenameReportResponse,
  DocRenameResult,
  DocRenameRenameItem,
  DocRenameRenameResult,
} from '../../src/shared/types'

const SUPPORTED_EXTS = new Set(['.pdf', '.docx'])

async function walkFolder(
  root: string,
  current: string,
  output: DocRenameFileInfo[],
): Promise<void> {
  const entries = await fs.readdir(current, { withFileTypes: true })
  entries.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
  for (const entry of entries) {
    const full = path.join(current, entry.name)
    if (entry.isDirectory()) {
      await walkFolder(root, full, output)
      continue
    }
    if (!entry.isFile()) continue
    const ext = path.extname(entry.name).toLowerCase()
    if (!SUPPORTED_EXTS.has(ext)) continue
    await grantFolder(current)
    await grantFile(full)
    const stat = await fs.stat(full)
    output.push({
      path: full,
      name: entry.name,
      size: stat.size,
      relativePath: path.relative(root, full),
    })
  }
}

export async function collectFiles(root: string): Promise<DocRenameFileInfo[]> {
  const files: DocRenameFileInfo[] = []
  await walkFolder(root, root, files)
  files.sort((a, b) => a.path.toLowerCase().localeCompare(b.path.toLowerCase()))
  return files
}

function sanitizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*]/g, '_')
}

async function uniqueTargetPath(dir: string, name: string): Promise<string> {
  const safe = sanitizeFileName(name)
  const ext = path.extname(safe)
  const base = path.basename(safe, ext)
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const suffix = attempt === 0 ? '' : `_${attempt}`
    const candidate = path.join(dir, `${base}${suffix}${ext}`)
    try {
      await fs.lstat(candidate)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return candidate
    }
  }
  throw new Error('同名文件过多，无法生成新的文件名')
}

const CERT_FILE_RE = /^(?<prefix>.+)-(?<date>\d{8})-(?<cert>[\u4e00-\u9fa5]{4}\d{11})-(?<product>.+)\.pdf$/i

function referencePriority(prefix: string): number {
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

async function findFolderReferenceName(folderPath: string): Promise<string | null> {
  let names: string[]
  try {
    names = await fs.readdir(folderPath)
  } catch {
    return null
  }
  const candidates = names
    .filter((name) => name.toLowerCase().endsWith('.pdf'))
    .map((name) => ({ name, match: CERT_FILE_RE.exec(name) }))
    .filter((item) => item.match?.groups?.prefix)
    .map((item) => ({
      name: item.name,
      prefix: item.match!.groups!.prefix.trim(),
      base: item.name.replace(/\.pdf$/i, ''),
    }))
    .sort((a, b) => {
      const diff = referencePriority(a.prefix) - referencePriority(b.prefix)
      return diff !== 0 ? diff : a.name.localeCompare(b.name)
    })
  return candidates[0]?.base ?? null
}

async function renameFolders(folderPaths: string[]): Promise<RenameItemResult[]> {
  const renamed: RenameItemResult[] = []
  const sorted = [...new Set(folderPaths)].sort((a, b) => {
    const depth = b.split(path.sep).length - a.split(path.sep).length
    return depth !== 0 ? depth : a.localeCompare(b)
  })
  for (const folder of sorted) {
    try {
      if (!await allowedFolder(folder)) continue
      const stat = await fs.stat(folder)
      if (!stat.isDirectory()) continue
      const targetName = await findFolderReferenceName(folder)
      if (!targetName) continue
      const parent = path.dirname(folder)
      const target = path.join(parent, targetName)
      if (path.resolve(folder) === path.resolve(target)) continue
      const item = await moveDocument({ from: folder, to: target, folder: true }, false, true)
      if (item.ok) await grantFolder(target)
      renamed.push(item)
    } catch {
      renamed.push({ from: folder, to: '', folder: true, ok: false, message: '无法访问目录' })
    }
  }
  return renamed
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function reportTimestamp(): string {
  const now = new Date()
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(
    now.getHours(),
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`
}

function formatExportDate(date: string): string {
  const raw = date.trim()
  if (/^\d{8}$/.test(raw)) return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`
  return raw
}

async function writeReport(
  folderPath: string,
  rows: DocRenameResult[],
): Promise<DocRenameReportResponse> {
  if (!folderPath) return { ok: false, message: '未选择文件夹' }
  if (!rows.length) return { ok: false, message: '没有处理结果' }
  try {
    const workbook = new Workbook()
    const sheet = workbook.addWorksheet('处理报告')
    const headers = [
      '原文件名',
      '文档类型',
      '识别到的编号',
      '识别到的产品名称/项目名称',
      '识别到的日期',
      '二维码检查结果',
      '新文件名',
      '是否成功',
      '失败原因',
      '错误分类',
      '处理时间',
    ]
    sheet.addRow(headers)
    const headerRow = sheet.getRow(1)
    headerRow.font = { bold: true }
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9EAF7' } }
    headerRow.alignment = { horizontal: 'center', vertical: 'middle' }

    for (const row of rows) {
      sheet.addRow([
        row.originalFilename,
        row.docType,
        row.idValue,
        row.nameValue,
        formatExportDate(row.dateValue),
        row.qrCheckResult,
        row.newFilename ? row.newFilename.replace(/\.[^.]+$/, '') : '',
        row.success ? '是' : '否',
        row.failureReason,
        row.errorCategory,
        row.processedAt,
      ])
    }

    const widths = [30, 16, 24, 32, 16, 18, 40, 10, 30, 18, 22]
    widths.forEach((width, index) => {
      sheet.getColumn(index + 1).width = width
    })
    sheet.views = [{ state: 'frozen', ySplit: 1 }]
    sheet.autoFilter = { from: 'A1', to: 'K1' }

    const filePath = path.join(folderPath, `重命名处理报告_${reportTimestamp()}.xlsx`)
    await workbook.xlsx.writeFile(filePath)
    return { ok: true, path: filePath }
  } catch (error) {
    return { ok: false, message: (error as Error).message }
  }
}

function decodeEntities(text: string): string {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
  }
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (match, name) => named[name.toLowerCase()] ?? match)
}

function visibleText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim()
}

interface RawPage {
  status: number
  finalUrl: string
  body: string
}

const activeRequests = new Set<http.ClientRequest>()

function decodeBody(buffer: Buffer): string {
  const probe = buffer.subarray(0, 2048).toString('latin1')
  const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(probe)?.[1]?.toLowerCase()
  if (charset && charset !== 'utf-8' && charset !== 'utf8') {
    try {
      return new TextDecoder(charset).decode(buffer)
    } catch {
      // fall through to UTF-8
    }
  }
  return buffer.toString('utf8')
}

function requestPage(url: string, depth = 6): Promise<RawPage> {
  return new Promise((resolve, reject) => {
    const isHttps = url.startsWith('https://')
    const options: https.RequestOptions = {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
      },
      timeout: 20000,
      rejectUnauthorized: false,
    }
    const request = isHttps ? https.get(url, options) : http.get(url, options)
    activeRequests.add(request)
    const release = () => activeRequests.delete(request)
    request.on('close', release)
    request.on('timeout', () => request.destroy(new Error('请求超时')))
    request.on('error', (error) => {
      release()
      reject(error)
    })
    request.on('response', (response) => {
      const status = response.statusCode ?? 0
      const location = response.headers.location
      if (status >= 300 && status < 400 && location && depth > 0) {
        response.resume()
        const next = new URL(location, url).toString()
        release()
        requestPage(next, depth - 1).then(resolve, reject)
        return
      }
      const chunks: Buffer[] = []
      response.on('data', (chunk: Buffer) => chunks.push(chunk))
      response.on('end', () => {
        release()
        resolve({ status, finalUrl: url, body: decodeBody(Buffer.concat(chunks)) })
      })
    })
  })
}

async function fetchPage(url: string, targetText: string): Promise<DocRenamePageCheck> {
  try {
    const response = await requestPage(url)
    const raw = response.body
    const visible = visibleText(raw)
    let containsTarget = false
    let snippet = ''
    if (targetText && visible.includes(targetText)) {
      containsTarget = true
      const index = visible.indexOf(targetText)
      snippet = visible.slice(Math.max(0, index - 60), index + targetText.length + 60)
    } else if (targetText && raw.includes(targetText)) {
      containsTarget = true
      const index = raw.indexOf(targetText)
      snippet = raw.slice(Math.max(0, index - 60), index + targetText.length + 60)
    }
    return {
      pageLoaded: true,
      httpStatus: response.status,
      finalUrl: response.finalUrl,
      containsTarget,
      matchedSnippet: snippet,
      error: '',
    }
  } catch (error) {
    return {
      pageLoaded: false,
      httpStatus: '',
      finalUrl: '',
      containsTarget: false,
      matchedSnippet: '',
      error: `Page fetch failed: ${(error as Error).message}`,
    }
  }
}

export function registerDocRenameIpc(): void {
  handle('doc-rename:pick-files', async (event): Promise<DocRenamePickResult> => {
    const options: Electron.OpenDialogOptions = {
      title: '选择 PDF / Word 文件（可多选）',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'PDF / Word', extensions: ['pdf', 'docx'] }],
      defaultPath: await dialogDefaultPath('doc-rename-files'),
    }
    const parent = BrowserWindow.fromWebContents(event.sender)
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || !result.filePaths.length) {
      return { canceled: true, folderPath: '', files: [] }
    }
    void rememberDialogDir('doc-rename-files', path.dirname(result.filePaths[0]))
    const files = await Promise.all(
      result.filePaths.map(async (filePath) => {
        await grantFile(filePath)
        await grantFolder(path.dirname(filePath))
        const stat = await fs.stat(filePath)
        return {
          path: filePath,
          name: path.basename(filePath),
          size: stat.size,
          relativePath: path.basename(filePath),
        }
      }),
    )
    return {
      canceled: false,
      folderPath: path.dirname(result.filePaths[0]),
      files,
    }
  })

  handle('doc-rename:pick-folder', async (event): Promise<DocRenamePickResult> => {
    const options: Electron.OpenDialogOptions = {
      title: '选择包含 PDF / Word 的文件夹（含子文件夹）',
      properties: ['openDirectory'],
      defaultPath: await dialogDefaultPath('doc-rename-folder'),
    }
    const parent = BrowserWindow.fromWebContents(event.sender)
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options)
    const folderPath = result.filePaths[0]
    if (result.canceled || !folderPath) {
      return { canceled: true, folderPath: '', files: [] }
    }
    await grantFolder(folderPath)
    void rememberDialogDir('doc-rename-folder', folderPath)
    return { canceled: false, folderPath, files: await collectFiles(folderPath) }
  })

  handle('doc-rename:read-file', async (_event, targetPath: unknown) => {
    if (typeof targetPath !== 'string' || !await allowedFile(targetPath, true)) return null
    try {
      const buffer = await fs.readFile(targetPath)
      return new Uint8Array(buffer)
    } catch {
      return null
    }
  })

  handle(
    'doc-rename:rename',
    async (
      _event,
      targets: unknown,
    ): Promise<DocRenameRenameResult> => {
      if (
        !Array.isArray(targets) ||
        targets.some(
          (item) =>
            !item ||
            typeof item.from !== 'string' ||
            typeof item.toName !== 'string' ||
            !item.from ||
            !item.toName,
        )
      ) {
        return {
          total: 0,
          renamed: 0,
          failed: 0,
          items: [{ from: '', to: '', ok: false, message: '重命名参数不合法' }],
        }
      }

      const items: DocRenameRenameItem[] = []
      for (const item of targets as Array<{ from: string; toName: string }>) {
        try {
          if (!await allowedFile(item.from, true) || !path.isAbsolute(item.from) || path.resolve(item.from) !== item.from ||
            !SUPPORTED_EXTS.has(path.extname(item.from).toLowerCase())) throw new Error('文件类型或路径不支持')
          const dir = path.dirname(item.from)
          if (path.resolve(item.from) === path.resolve(dir, sanitizeFileName(item.toName))) {
            items.push({
              from: item.from,
              to: item.from,
              ok: true,
              finalName: path.basename(item.from),
            })
            continue
          }
          const target = await uniqueTargetPath(dir, item.toName)
          const moved = await moveDocument({ from: item.from, to: target })
          if (moved.ok) await grantFile(target)
          items.push({ ...moved, finalName: moved.ok ? path.basename(target) : undefined })
        } catch (error) {
          items.push({
            from: item.from,
            to: item.toName,
            ok: false,
            message: '无法创建目标名称，请检查文件夹权限',
          })
        }
      }
      return {
        total: items.length,
        renamed: items.filter((item) => item.ok).length,
        failed: items.filter((item) => !item.ok).length,
        items,
      }
    },
  )

  handle('doc-rename:rename-folders', async (_event, folders: unknown) => {
    if (!Array.isArray(folders) || folders.length > 5000 || folders.some((item) => typeof item !== 'string' || !item)) {
      return []
    }
    return renameFolders(folders as string[])
  })

  handle(
    'doc-rename:export-report',
    async (_event, folderPath: unknown, rows: unknown): Promise<DocRenameReportResponse> => {
      if (typeof folderPath !== 'string' || !folderPath) {
        return { ok: false, message: '未选择文件夹' }
      }
      if (!Array.isArray(rows)) return { ok: false, message: '报告数据不合法' }
      if (!await allowedFolder(folderPath)) return { ok: false, message: '请重新选择导出文件夹' }
      return writeReport(folderPath, rows as DocRenameResult[])
    },
  )

  handle(
    'doc-rename:fetch-page',
    async (_event, url: unknown, targetText: unknown): Promise<DocRenamePageCheck> => {
      if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
        return {
          pageLoaded: false,
          httpStatus: '',
          finalUrl: '',
          containsTarget: false,
          matchedSnippet: '',
          error: '二维码内容不是网址',
        }
      }
      return fetchPage(url, typeof targetText === 'string' ? targetText : '')
    },
  )

  handle('doc-rename:show-in-folder', async (_event, targetPath: unknown) => {
    if (typeof targetPath === 'string' && await allowedAnyFile(targetPath)) shell.showItemInFolder(targetPath)
  })

  handle('doc-rename:abort-fetch', () => {
    for (const request of activeRequests) {
      request.destroy(new Error('已终止'))
    }
    activeRequests.clear()
  })
}
