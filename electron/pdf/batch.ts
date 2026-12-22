import path from 'node:path'
import { promises as fs } from 'node:fs'
import { sanitizeSuffix } from '../../src/shared/pdfOutput.ts'
import type { PdfBatchProgress, PdfOutputOptions } from '../../src/shared/types'
import { PdfProcessError } from './processor.ts'
import { fileVersion } from './commit.ts'
import { PauseGate, schedule } from './scheduler.ts'
import { operate, type Execute, type Item, type Options, type Plan } from './operation.ts'

async function resolveOutputPath(
  inputPath: string,
  options: PdfOutputOptions,
  reserved: Set<string>,
) {
  if (options.outputMode === 'overwrite') return { output: inputPath, collision: false }

  const suffix = sanitizeSuffix(options.suffix)
  if (!suffix) throw new PdfProcessError('invalid', '请填写输出后缀，例如 -已处理')

  const dir = options.outputDir?.trim() || path.dirname(inputPath)
  try {
    const stat = await fs.stat(dir)
    if (!stat.isDirectory()) throw new Error('not a directory')
  } catch {
    throw new PdfProcessError('io', '输出文件夹不存在，请重新选择')
  }
  const base = path.basename(inputPath, path.extname(inputPath))
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const tail = attempt === 0 ? '' : `_${attempt}`
    const candidate = path.join(dir, `${base}${suffix}${tail}.pdf`)
    const key = process.platform === 'linux' ? candidate : candidate.toLowerCase()
    if (reserved.has(key)) continue
    try {
      await fs.lstat(candidate)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      reserved.add(key)
      return { output: candidate, collision: attempt > 0 }
    }
  }
  throw new PdfProcessError('io', '同名输出文件过多，无法生成新文件名')
}


export interface Risks {
  errors: Item[]
  collisions: string[]
}

interface BatchControl {
  signal: AbortSignal
  confirm: (overwrite: boolean, count: number, signed: string[], risks: Risks) =>
    Promise<{ approved: boolean; backup: boolean }>
  progress: (state: PdfBatchProgress) => void
  execute?: Execute
  gate?: PauseGate
  prepare?: (files: Plan[]) => Promise<void>
  checkpoint?: (plans: Plan[]) => Promise<void>
  completed?: (plan: Plan) => Promise<void>
  expected?: Map<string, Plan>
}

function failure(inputPath: string, error: unknown): Item {
  return {
    inputPath, inputName: path.basename(inputPath), ok: false,
    code: error instanceof PdfProcessError ? error.code : 'io',
    message: error instanceof PdfProcessError ? error.message : '文件读写失败，请检查文件及目录权限',
  }
}

export async function runPdfBatch(paths: string[], options: Options, control: BatchControl) {
  const { signal, confirm, progress, gate = new PauseGate(), execute = operate as Execute } = control
  if (paths.some(file => !path.isAbsolute(file) || path.extname(file).toLowerCase() !== '.pdf') ||
      (options.outputDir && !path.isAbsolute(options.outputDir))) {
    throw new PdfProcessError('invalid', '文件或目录路径不合法')
  }
  const startedAt = Date.now()
  const files = [...new Set(paths.map(file => path.resolve(file)))]
  const total = files.length
  const results = new Map<string, Item>()
  const inspected = new Map<string, Omit<Plan, 'output'>>()
  const versions = new Map<string, string>()
  const sizes = new Map<string, number>()
  const overwrite = options.outputMode === 'overwrite'
  const risks: Risks = { errors: [], collisions: [] }
  let phaseStart = startedAt
  let pausedAtStart = 0
  function report(phase: 'inspect' | 'write', done: number, currentName: string, concurrency: number) {
    const completed = done - (phase === 'write' ? risks.errors.length : 0)
    const elapsed = Date.now() - phaseStart - (gate.elapsed - pausedAtStart)
    const etaSeconds = completed > 0 && elapsed > 0
      ? Math.ceil(elapsed / completed * (total - done) / 1000) : undefined
    progress({ phase, done, total, currentName, concurrency, etaSeconds, paused: gate.paused })
  }

  // Read metadata in bounded groups so large PDFs can be scheduled alone.
  for (let i = 0; i < total && !signal.aborted; i += 32) {
    await gate.wait(signal)
    await Promise.all(files.slice(i, i + 32).map(async input => {
      try {
        const version = await fileVersion(input)
        versions.set(input, version)
        sizes.set(input, Number(version.split(':')[2]))
      } catch { /* reported below */ }
    }))
  }
  if (!signal.aborted && !control.expected) {
    await control.prepare?.(files.map(input => ({
      input, output: '', source: versions.get(input) ?? '', signed: false, pages: 0,
    })))
  }
  const bytes = (input: string) => sizes.get(input) ?? 0
  let done = 0
  await schedule(files, signal, gate, bytes, async (input, limit) => {
    report('inspect', done, path.basename(input), limit)
    try {
      const source = versions.get(input)
      if (!source) throw new PdfProcessError('io', '无法读取文件，请检查文件是否存在')
      if (control.expected && control.expected.get(input)?.source !== source) {
        throw new PdfProcessError('invalid', '源文件已变化，未继续处理')
      }
      const info = await execute({ type: 'inspect', input }, signal)
      inspected.set(input, { input, source, signed: info.hasSignature, pages: info.pageCount })
    } catch (error) {
      if (!signal.aborted) results.set(input, failure(input, error))
    }
    done++
  })

  // Reserve names in import order, independent of worker completion order.
  const plans: Plan[] = []
  const reserved = new Set<string>()
  for (const input of files) {
    if (signal.aborted) break
    const entry = inspected.get(input)
    if (!entry) continue
    try {
      const { output, collision } = await resolveOutputPath(input, options, reserved)
      const expected = control.expected?.get(input)
      if (expected?.output && output !== expected.output) throw new PdfProcessError('invalid', '输出路径已变化，未继续处理')
      if (collision) risks.collisions.push(path.basename(input) + ' → ' + path.basename(output))
      plans.push({ ...entry, output })
    } catch (error) {
      results.set(input, failure(input, error))
    }
  }
  risks.errors = [...results.values()]
  const signed = plans.filter(plan => plan.signed).map(plan => path.basename(plan.input))
  await gate.wait(signal)
  const review = overwrite || signed.length || risks.errors.length || risks.collisions.length
  const decision = !signal.aborted && plans.length && review
    ? await confirm(overwrite, plans.length, signed, risks)
    : { approved: true, backup: false }
  if (decision.approved && !signal.aborted && plans.length) {
    await control.checkpoint?.(plans)
    phaseStart = Date.now()
    pausedAtStart = gate.elapsed
    await schedule(plans, signal, gate, plan => bytes(plan.input), async (plan, limit) => {
      const { input, output, source, signed, pages } = plan
      const inputName = path.basename(input)
      report('write', results.size, inputName, limit)
      try {
        if (await fileVersion(input) !== source) throw new PdfProcessError('invalid', '文件在预检后发生变化')
        const item = await execute({ type: 'write', plan, options, backup: decision.backup }, signal)
        results.set(input, { inputName, inputPath: input, outputPath: output, ok: true, signed, verifiedPages: pages, ...item })
      } catch (error) {
        if (signal.aborted) return
        results.set(input, failure(input, error))
      }
      await control.completed?.(plan)
      report('write', results.size, '', limit)
    })
  }
  const items: Item[] = files.map(inputPath => results.get(inputPath) ?? {
    inputPath, inputName: path.basename(inputPath), ok: false, cancelled: true, message: '已取消',
  })
  const succeeded = items.filter(item => item.ok).length
  const cancelled = total - results.size
  progress({ phase: 'write', done: results.size, total, currentName: '' })
  return { total, succeeded, cancelled, failed: results.size - succeeded, items, durationMs: Date.now() - startedAt }
}
