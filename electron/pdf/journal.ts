import { promises as fs } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { PdfKind, PdfRecovery } from '../../src/shared/types'
import type { Options, Plan } from './operation.ts'
import { fileVersion } from './commit.ts'

async function directoryId(dir: string) {
  const stat = await fs.lstat(dir, { bigint: true })
  if (!stat.isDirectory()) throw new Error('输出目录不合法')
  return [await fs.realpath(dir), stat.dev, stat.ino, stat.birthtimeNs].join(':')
}

export function journal(dir: string, kind: PdfKind) {
  const file = path.join(dir, kind + '.jsonl')
  const indices = new Map<string, number>()
  async function start(plans: Plan[], options: Options) {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 })
    const outputId = options.outputDir && options.outputMode === 'suffix'
      ? await directoryId(options.outputDir) : undefined
    const temp = path.join(dir, randomUUID() + '.tmp')
    const handle = await fs.open(temp, 'wx', 0o600)
    try {
      await handle.writeFile(JSON.stringify({ plans, options, outputId }) + '\n')
      await handle.sync()
    } finally {
      await handle.close()
    }
    await fs.rename(temp, file)
    indices.clear()
    plans.forEach(({ input }, index) => indices.set(input, index))
  }
  async function completed(plan: Plan) {
    const handle = await fs.open(file, 'a', 0o600)
    try {
      await handle.writeFile(String(indices.get(plan.input)) + '\n')
      await handle.sync()
    } finally {
      await handle.close()
    }
  }
  async function read() {
    let raw: string
    try {
      raw = await fs.readFile(file, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
    const [first, ...lines] = raw.split('\n')
    const { plans, options, outputId } = JSON.parse(first) as { outputId?: string; plans: Plan[]; options: Options }
    if (!Array.isArray(plans) || plans.length > 5000 || !options) throw new Error('恢复记录损坏')
    const validDir = !outputId || (!!options.outputDir &&
      await directoryId(options.outputDir).catch(() => '') === outputId)
    const finished = new Set(lines.filter(line => /^\d+$/.test(line)).map(Number))
    const pending: Plan[] = []
    const conflicts: string[] = []
    for (const [index, plan] of plans.entries()) {
      if (finished.has(index)) continue
      // A crash can occur between atomic publication and writing the completion marker.
      const unchanged = await fileVersion(plan.input).catch(() => '') === plan.source
      const available = !plan.output || plan.output === plan.input || await fs.lstat(plan.output)
        .then(() => false, error => error.code === 'ENOENT')
      if (validDir && plan.source && unchanged && available) pending.push(plan)
      else conflicts.push(path.basename(plan.input))
    }
    const summary: PdfRecovery = {
      total: plans.length, pending: pending.length, skipped: conflicts.length,
      outputMode: options.outputMode, outputDir: options.outputDir ?? '', suffix: options.suffix,
    }
    return { pending, options, summary, conflicts }
  }
  return { start, completed, read, clear: () => fs.rm(file, { force: true }) }
}
