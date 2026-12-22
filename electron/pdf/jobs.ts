import { app, BrowserWindow, dialog, type WebContents } from 'electron'
import path from 'node:path'
import type { PdfBatchProgress, PdfBatchResponse, PdfKind } from '../../src/shared/types'
import { allowedFile, allowedFolder, grantFile, handle, validPath } from '../access'
import { journal } from './journal'
import { PdfProcessError } from './processor'
import { PauseGate } from './scheduler'
import { executeInWorker } from './pool'
import { validOptions } from './validate'
import { runPdfBatch } from './batch'
import type { Options, Plan } from './operation'

const active = new Map<PdfKind, { controller: AbortController; gate: PauseGate; report: () => void }>()
const invalid = (message: string): PdfBatchResponse => ({ ok: false, code: 'invalid', message })
const validKind = (kind: unknown): kind is PdfKind => kind === 'print' || kind === 'watermark'
function record(kind: PdfKind) {
  return journal(path.join(app.getPath('userData'), 'pending'), kind)
}

async function execute(sender: WebContents, kind: PdfKind, paths?: string[], options?: Options): Promise<PdfBatchResponse> {
  if (active.has(kind)) return invalid('已有任务正在运行')
  const parent = BrowserWindow.fromWebContents(sender)
  if (!parent) return invalid('窗口已关闭')
  const controller = new AbortController()
  const gate = new PauseGate()
  const stop = () => controller.abort()
  const log = record(kind)
  let last: PdfBatchProgress = { phase: 'inspect', done: 0, total: paths?.length ?? 0, currentName: '' }
  function report(state = last) {
    last = state
    if (!sender.isDestroyed()) sender.send(kind === 'print' ? 'pdf:batch-progress' : 'watermark:progress',
      { ...state, paused: gate.paused })
  }
  active.set(kind, { controller, gate, report })
  sender.once('destroyed', stop)
  sender.once('did-start-loading', stop)
  try {
    const saved = await log.read()
    let expected: Map<string, Plan> | undefined
    if (!paths && saved) {
      if (!saved.pending.length) return invalid('没有可安全续跑的文件')
      const answer = await dialog.showMessageBox(parent, {
        type: 'warning', message: '继续上次任务 · ' + saved.pending.length + ' 份',
        detail: [
          saved.options.outputMode === 'overwrite' ? '覆盖原文件' : '另存副本 ' + saved.options.suffix,
          saved.options.outputDir || '原文件目录',
          ...saved.pending.slice(0, 5).map(p => p.input),
          saved.conflicts.length ? '已变化或已存在输出，跳过 ' + saved.conflicts.length + ' 份' : '',
          ...saved.conflicts.slice(0, 5),
        ].filter(Boolean).join('\n'),
        buttons: ['取消', '继续预检'], defaultId: 0, cancelId: 0,
      })
      if (answer.response !== 1) return invalid('已保留续跑记录')
      paths = saved.pending.map(plan => plan.input)
      expected = new Map(saved.pending.map(plan => [plan.input, plan]))
      options = saved.options
    } else if (saved) return invalid('请先继续或清除上次中断的任务')
    if (!Array.isArray(paths) || !paths.length || paths.length > 5000 || !options ||
        !validOptions(options, kind === 'watermark')) return invalid('文件数量或处理参数不合法')
    if (options.outputDir && (!validPath(options.outputDir) || (!expected && !await allowedFolder(options.outputDir)))) {
      return invalid('请重新选择输出目录')
    }
    for (let i = 0; i < paths.length; i += 32) {
      const valid = await Promise.all(paths.slice(i, i + 32).map(file =>
        expected ? validPath(file) && /\.pdf$/i.test(file) : allowedFile(file)))
      if (valid.includes(false)) return invalid('请重新选择有效的 PDF 文件')
    }
    let started = false
    if (controller.signal.aborted) return invalid('已取消')
    const result = await runPdfBatch(paths, options, {
      signal: controller.signal, gate, expected, execute: executeInWorker, progress: report,
      checkpoint: async plans => {
        await log.start(plans, options!)
        started = true
      },
      completed: log.completed,
      confirm: async (overwrite, count, signed, risks) => {
        const action = overwrite ? '覆盖原文件' : '生成副本'
        const errors = risks.errors.map(row => row.inputName + ' · ' + row.message)
        const group = (name: string, values: string[]) => values.length
          ? [name + ' ' + values.length + ' 份', ...values.slice(0, 4), values.length > 4 ? '…' : ''].join('\n') : ''
        const answer = await dialog.showMessageBox(parent, {
          type: 'warning', title: 'PDF 批量预检',
          message: '可处理 ' + count + ' 份 · ' + action,
          detail: [
            overwrite ? '原件将被替换，请确认备份选项。' : '原件将保留。',
            group('无法处理，将跳过', errors), group('原数字签名将失效', signed),
            group('重名，自动编号', risks.collisions),
          ].filter(Boolean).join('\n'),
          ...(overwrite ? { checkboxLabel: '在原目录保留 .bak.pdf 备份', checkboxChecked: true } : {}),
          buttons: ['取消', action], defaultId: 0, cancelId: 0,
        })
        return { approved: answer.response === 1, backup: answer.checkboxChecked }
      },
    })
    if (started && !controller.signal.aborted) await log.clear()
    for (const item of result.items) {
      if (item.outputPath) await grantFile(item.outputPath).catch(() => undefined)
      if (item.backupPath) await grantFile(item.backupPath).catch(() => undefined)
      if (expected) await grantFile(item.inputPath).catch(() => undefined)
    }
    return { ok: true, result }
  } catch (error) {
    if (error instanceof PdfProcessError) return { ok: false, code: error.code, message: error.message }
    return invalid('任务中断，请检查文件和续跑记录')
  } finally {
    sender.removeListener('destroyed', stop)
    sender.removeListener('did-start-loading', stop)
    active.delete(kind)
  }
}

export function registerPdfJobs() {
  handle('pdf:run-batch', (event, paths, options) => Array.isArray(paths)
    ? execute(event.sender, 'print', paths, options) : invalid('请选择文件'))
  handle('watermark:run', (event, paths, options) => Array.isArray(paths)
    ? execute(event.sender, 'watermark', paths, options) : invalid('请选择文件'))
  handle('pdf:cancel-batch', (_, kind) => {
    if (validKind(kind)) active.get(kind)?.controller.abort()
  })
  handle('pdf:pause', (_, kind, paused) => {
    if (!validKind(kind) || typeof paused !== 'boolean') return
    const job = active.get(kind)
    job?.gate.set(paused)
    job?.report()
  })
  handle('pdf:recovery', async (_, kind) => {
    if (!validKind(kind) || active.has(kind)) return null
    const saved = await record(kind).read()
    if (!saved) return null
    if (!saved.conflicts.length && !saved.pending.length) {
      await record(kind).clear()
      return null
    }
    return saved.summary
  })
  handle('pdf:resume', (event, kind) => validKind(kind) ? execute(event.sender, kind) : invalid('工具不合法'))
  handle('pdf:discard', async (_, kind) => {
    if (validKind(kind) && !active.has(kind)) await record(kind).clear()
  })
}
