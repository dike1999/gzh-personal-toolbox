import { createHash, randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type {
  CompareRunFileStamp,
  CompareRunRecord,
  CompareRunRestoreResult,
  CompareRunReview,
  CompareRunSaveResult,
} from '../../src/shared/types'

const ID_PATTERN = /^[A-Za-z0-9_-]{6,80}$/
const MAX_RUNS = 30
const MAX_TOTAL_BYTES = 12_000_000
const MAX_RESULT_BYTES = 2_500_000

interface StoredCompareRun extends CompareRunRecord {
  canonical: { a: string; b: string }
}

const queues = new Map<string, Promise<void>>()

function enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(key) ?? Promise.resolve()
  const next = previous.catch(() => undefined).then(task)
  queues.set(key, next.then(() => undefined, () => undefined))
  return next
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function cutText(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  const cleaned = value.split('\u0000').join('').replace(/\r\n?/g, '\n')
  return cleaned.length > max ? cleaned.slice(0, max) : cleaned
}

function toCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  return Math.max(0, Math.trunc(value))
}

function sanitizeReview(raw: unknown): CompareRunReview {
  const item = isRecord(raw) ? raw : {}
  const reviewedIds = Array.isArray(item.reviewedIds)
    ? item.reviewedIds
        .filter((value): value is string => typeof value === 'string')
        .slice(0, 5000)
        .map((value) => cutText(value, 200))
    : []
  const roleOverrides = Array.isArray(item.roleOverrides)
    ? item.roleOverrides
        .filter((value): value is [unknown, unknown] =>
          Array.isArray(value) && value.length >= 2 && typeof value[0] === 'string' && typeof value[1] === 'boolean')
        .slice(0, 5000)
        .map(([id, flag]) => [cutText(id, 200), flag as boolean] as [string, boolean])
    : []
  return {
    reviewedIds,
    roleOverrides,
    suppressFixedSymbolDiffs: item.suppressFixedSymbolDiffs === true,
  }
}

function sanitizeStamp(raw: unknown): CompareRunFileStamp | null {
  if (!isRecord(raw)) return null
  const filePath = typeof raw.path === 'string' ? raw.path : ''
  const name = cutText(raw.name, 300).trim()
  if (!filePath || !name) return null
  const folderHint = cutText(raw.folderHint, 300).trim()
  const sha256 = typeof raw.sha256 === 'string' && /^[a-f0-9]{64}$/.test(raw.sha256) ? raw.sha256 : undefined
  return {
    path: filePath,
    name,
    size: toCount(raw.size),
    pageCount: toCount(raw.pageCount),
    ...(folderHint ? { folderHint } : {}),
    ...(sha256 ? { sha256 } : {}),
  }
}

async function authorizeStamp(
  raw: unknown,
  authorize: (filePath: string) => Promise<string | null>,
): Promise<{ stamp: CompareRunFileStamp; canonical: string } | null> {
  const stamp = sanitizeStamp(raw)
  if (!stamp) return null
  const canonical = await authorize(stamp.path).catch(() => null)
  if (!canonical) return null
  return { stamp, canonical }
}

function sanitizeResult(raw: unknown): unknown | null {
  if (!isRecord(raw)) return null
  if (typeof raw.pageCount !== 'number' || !Number.isFinite(raw.pageCount)) return null
  if (!Array.isArray(raw.diffs)) return null
  let serialized: string
  try {
    serialized = JSON.stringify(raw)
  } catch {
    return null
  }
  if (!serialized || Buffer.byteLength(serialized) > MAX_RESULT_BYTES) return null
  return raw
}

function normalizeStored(raw: unknown): StoredCompareRun | null {
  if (!isRecord(raw)) return null
  if (typeof raw.id !== 'string' || !ID_PATTERN.test(raw.id)) return null
  if (typeof raw.at !== 'number' || !Number.isFinite(raw.at) || raw.at <= 0) return null
  const files = isRecord(raw.files) ? raw.files : null
  const canonical = isRecord(raw.canonical) ? raw.canonical : null
  if (!files || !canonical) return null
  const a = sanitizeStamp(files.a)
  const b = sanitizeStamp(files.b)
  const canonicalA = typeof canonical.a === 'string' ? canonical.a : ''
  const canonicalB = typeof canonical.b === 'string' ? canonical.b : ''
  if (!a || !b || !canonicalA || !canonicalB) return null
  if (!isRecord(raw.result) || !Array.isArray(raw.result.diffs)) return null
  return {
    id: raw.id,
    at: Math.trunc(raw.at),
    files: { a, b },
    result: raw.result,
    review: sanitizeReview(raw.review),
    canonical: { a: canonicalA, b: canonicalB },
  }
}

async function readStoredRuns(file: string): Promise<StoredCompareRun[]> {
  try {
    const raw = await fs.readFile(file, 'utf8')
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(normalizeStored)
      .filter((item): item is StoredCompareRun => Boolean(item))
  } catch {
    return []
  }
}

async function writeStoredRuns(file: string, runs: StoredCompareRun[]): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
  const temp = `${file}.${randomUUID()}.tmp`
  try {
    await fs.writeFile(temp, JSON.stringify(runs), { mode: 0o600, flag: 'wx' })
    await fs.rename(temp, file)
  } catch (error) {
    await fs.rm(temp, { force: true }).catch(() => undefined)
    throw error
  }
}

export function saveCompareRunFile(
  file: string,
  raw: unknown,
  authorize: (filePath: string) => Promise<string | null>,
): Promise<CompareRunSaveResult> {
  return enqueue(file, async () => {
    if (!isRecord(raw)) return { ok: false, message: '比对记录不合法' }
    if (typeof raw.id !== 'string' || !ID_PATTERN.test(raw.id)) {
      return { ok: false, message: '比对记录编号不合法' }
    }
    if (typeof raw.at !== 'number' || !Number.isFinite(raw.at) || raw.at <= 0) {
      return { ok: false, message: '比对时间不合法' }
    }
    const files = isRecord(raw.files) ? raw.files : null
    if (!files) return { ok: false, message: '比对文件信息不合法' }
    const [a, b] = await Promise.all([
      authorizeStamp(files.a, authorize),
      authorizeStamp(files.b, authorize),
    ])
    if (!a || !b) return { ok: false, message: '只能保存本次选择的本地 PDF 文件' }
    if (!a.stamp.sha256 || !b.stamp.sha256) return { ok: false, message: '缺少有效的比对文件指纹' }
    const result = sanitizeResult(raw.result)
    if (!result) return { ok: false, message: '比对结果过大或不合法，未保存历史快照' }
    const record: StoredCompareRun = {
      id: raw.id,
      at: Math.trunc(raw.at),
      files: { a: a.stamp, b: b.stamp },
      result,
      review: sanitizeReview(raw.review),
      canonical: { a: a.canonical, b: b.canonical },
    }
    const existing = await readStoredRuns(file)
    const merged = [record, ...existing.filter((item) => item.id !== record.id)]
    const kept: StoredCompareRun[] = []
    let total = 0
    for (const item of merged) {
      if (kept.length >= MAX_RUNS) break
      const length = Buffer.byteLength(JSON.stringify(item))
      if (kept.length > 0 && total + length > MAX_TOTAL_BYTES) break
      kept.push(item)
      total += length
    }
    try {
      await writeStoredRuns(file, kept)
    } catch {
      return { ok: false, message: '保存比对历史失败' }
    }
    return { ok: true }
  })
}

export function restoreCompareRunFile(file: string, id: unknown): Promise<CompareRunRestoreResult> {
  return enqueue(file, async () => {
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
      return { ok: false, message: '历史比对记录编号不合法' }
    }
    const runs = await readStoredRuns(file)
    const stored = runs.find((item) => item.id === id)
    if (!stored) return { ok: false, message: '历史比对记录不存在或已清理' }
    const readSide = async (side: 'a' | 'b'): Promise<Uint8Array | null> => {
      const stamp = stored.files[side]
      const canonical = stored.canonical[side]
      if (!stamp.sha256) return null
      try {
        const stat = await fs.lstat(stamp.path)
        if (!stat.isFile() || stat.size !== stamp.size) return null
        if (await fs.realpath(stamp.path) !== canonical) return null
        const bytes = await fs.readFile(stamp.path)
        if (bytes.length !== stamp.size || createHash('sha256').update(bytes).digest('hex') !== stamp.sha256) return null
        return new Uint8Array(bytes)
      } catch {
        return null
      }
    }
    const [bytesA, bytesB] = await Promise.all([readSide('a'), readSide('b')])
    const missing: Array<'A' | 'B'> = []
    if (!bytesA) missing.push('A')
    if (!bytesB) missing.push('B')
    const run: CompareRunRecord = {
      id: stored.id,
      at: stored.at,
      files: stored.files,
      result: stored.result,
      review: stored.review,
    }
    return {
      ok: true,
      run,
      ...(bytesA ? { bytesA } : {}),
      ...(bytesB ? { bytesB } : {}),
      ...(missing.length ? { missing } : {}),
    }
  })
}

export function clearCompareRunsFile(file: string): Promise<void> {
  return enqueue(file, async () => {
    await fs.rm(file, { force: true }).catch(() => undefined)
  })
}
