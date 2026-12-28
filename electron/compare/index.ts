import { app, BrowserWindow, dialog, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { allowedFile, handle, validOutputFile } from '../access'
import { dialogDefaultPath, rememberDialogDir } from '../dialogDir'
import type {
  CompareExportCombo,
  CompareExportDiff,
  CompareExportFileInfo,
  CompareExportPayload,
  CompareExportResponse,
  CompareExportSpan,
  CompareIdentityFields,
} from '../../src/shared/types'
import { buildCompareWorkbook } from './workbook'
import { clearCompareRunsFile, restoreCompareRunFile, saveCompareRunFile } from './runStore'

const MAX_COMBOS = 300
const MAX_DIFFS = 30000
const MAX_TEXT = 32000
const MAX_RECENT_EXPORTS = 50
const recentExports = new Set<string>()

function cutText(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  const cleaned = value.split('\u0000').join('').replace(/\r\n?/g, '\n')
  return cleaned.length > max ? cleaned.slice(0, max) : cleaned
}

function toInt(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return min
  return Math.max(min, Math.min(max, Math.trunc(value)))
}

function sanitizeFileInfo(raw: unknown): CompareExportFileInfo | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const name = cutText(item.name, 300).trim()
  if (!name) return null
  return {
    name,
    folder: cutText(item.folder, 300).trim(),
    pageCount: toInt(item.pageCount, 0, 100000),
  }
}

function sanitizeIdentity(raw: unknown): CompareIdentityFields {
  const item = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  return {
    date: cutText(item.date, 60).trim(),
    verifyCode: cutText(item.verifyCode, 80).trim(),
    certNo: cutText(item.certNo, 80).trim(),
    productName: cutText(item.productName, 200).trim(),
  }
}

function sanitizeDiff(raw: unknown): CompareExportDiff | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const type = cutText(item.type, 40).trim()
  if (!type) return null
  const aText = cutText(item.aText, MAX_TEXT)
  const bText = cutText(item.bText, MAX_TEXT)
  const toSpans = (rawSpans: unknown, fallbackText: string): CompareExportSpan[] => {
    if (!Array.isArray(rawSpans)) return []
    const spans: CompareExportSpan[] = []
    let budget = MAX_TEXT
    for (const rawSpan of rawSpans) {
      if (!rawSpan || typeof rawSpan !== 'object' || budget <= 0) break
      const span = rawSpan as Record<string, unknown>
      const text = cutText(span.text, budget)
      if (!text) continue
      budget -= text.length
      const kindRaw = cutText(span.kind, 20).trim()
      const kind = ['equal', 'removed', 'added', 'replace', 'space'].includes(kindRaw)
        ? kindRaw
        : 'replace'
      spans.push({ kind, text })
    }
    if (spans.length) return spans
    return fallbackText ? [{ kind: 'replace', text: fallbackText }] : []
  }
  return {
    page: toInt(item.page, 0, 100000),
    location: cutText(item.location, 300),
    type,
    aText,
    bText,
    aSpans: toSpans(item.aSpans, aText),
    bSpans: toSpans(item.bSpans, bText),
    reason: cutText(item.reason, 2000),
    hasOcr: item.hasOcr === true,
    reviewed: item.reviewed === true,
    lowConfidence: item.lowConfidence === true,
    matchUncertain: item.matchUncertain === true,
  }
}

function sanitizeCombo(raw: unknown, seq: number, diffBudget: number): CompareExportCombo | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const filesRaw = item.files && typeof item.files === 'object'
    ? item.files as Record<string, unknown>
    : null
  if (!filesRaw) return null
  if (!Array.isArray(item.diffs) || item.diffs.length > diffBudget) return null
  const fileA = sanitizeFileInfo(filesRaw.a)
  const fileB = sanitizeFileInfo(filesRaw.b)
  if (!fileA || !fileB) return null
  const diffs: CompareExportDiff[] = []
  for (const rawDiff of item.diffs) {
    const diff = sanitizeDiff(rawDiff)
    if (!diff) return null
    diffs.push(diff)
  }
  return {
    seq,
    versionLabel: cutText(item.versionLabel, 40).trim() || 'V1',
    comparedAt: cutText(item.comparedAt, 40).trim(),
    files: { a: fileA, b: fileB },
    identity: sanitizeIdentity(item.identity),
    identityFile: item.identityFile === 'a' ? 'a' : 'b',
    diffs,
  }
}

function sanitizePayload(raw: unknown): CompareExportPayload | null {
  if (!raw || typeof raw !== 'object') return null
  const payload = raw as Record<string, unknown>
  if (!Array.isArray(payload.combos) || !payload.combos.length || payload.combos.length > MAX_COMBOS) {
    return null
  }
  const combos: CompareExportCombo[] = []
  let diffBudget = MAX_DIFFS
  for (const rawCombo of payload.combos) {
    const combo = sanitizeCombo(rawCombo, combos.length + 1, diffBudget)
    if (!combo) return null
    diffBudget -= combo.diffs.length
    combos.push(combo)
  }
  return {
    exportedAt: cutText(payload.exportedAt, 40).trim(),
    combos,
  }
}

function exportTimestamp(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`
}

function compareRunsFile(): string {
  return path.join(app.getPath('userData'), 'history', 'compare-runs.json')
}

export function registerCompareIpc(): void {
  handle('compare:save-run', async (_event, raw: unknown) => saveCompareRunFile(
    compareRunsFile(),
    raw,
    async (filePath) => (await allowedFile(filePath))
      ? fs.realpath(filePath).catch(() => null)
      : null,
  ))

  handle('compare:restore-run', async (_event, id: unknown) => restoreCompareRunFile(compareRunsFile(), id))

  handle('compare:clear-runs', async () => clearCompareRunsFile(compareRunsFile()))

  handle(
    'compare:export-excel',
    async (event, raw: unknown): Promise<CompareExportResponse> => {
      const payload = sanitizePayload(raw)
      if (!payload) return { ok: false, message: '导出数据不合法' }

      const directory = await dialogDefaultPath('compare-export')
      const fileName = `文件比对结果_${exportTimestamp()}.xlsx`
      const options: Electron.SaveDialogOptions = {
        title: '导出比对结果',
        defaultPath: directory ? path.join(directory, fileName) : fileName,
        filters: [{ name: 'Excel 工作簿', extensions: ['xlsx'] }],
      }
      const parent = BrowserWindow.fromWebContents(event.sender)
      const result = parent
        ? await dialog.showSaveDialog(parent, options)
        : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) return { ok: false, canceled: true }

      let target = result.filePath
      if (!/\.xlsx$/i.test(target)) target += '.xlsx'
      if (!(await validOutputFile(target, '.xlsx'))) {
        return { ok: false, message: '请选择有效的保存位置' }
      }

      let buffer: Buffer
      try {
        buffer = await buildCompareWorkbook(payload)
      } catch (cause) {
        return { ok: false, message: `生成 Excel 失败：${(cause as Error).message}` }
      }

      const temporary = path.join(
        path.dirname(target),
        `.${path.basename(target)}.${randomUUID()}.tmp`,
      )
      try {
        await fs.writeFile(temporary, buffer, { flag: 'wx' })
        await fs.rename(temporary, target)
      } catch (cause) {
        return { ok: false, message: `写入 Excel 失败：${(cause as Error).message}` }
      } finally {
        await fs.unlink(temporary).catch(() => undefined)
      }

      void rememberDialogDir('compare-export', path.dirname(target))
      recentExports.add(target)
      if (recentExports.size > MAX_RECENT_EXPORTS) {
        const oldest = recentExports.values().next().value
        if (oldest) recentExports.delete(oldest)
      }
      return { ok: true, path: target }
    },
  )

  handle('compare:show-exported', async (_event, targetPath: unknown) => {
    if (
      typeof targetPath !== 'string'
      || !recentExports.has(targetPath)
      || !(await validOutputFile(targetPath, '.xlsx'))
    ) {
      return
    }
    shell.showItemInFolder(targetPath)
  })
}
