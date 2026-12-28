import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PdfFileInfo } from '../../shared/types'
import { useFileDrop } from '../../hooks/useFileQueue'
import { useToolTask } from '../../hooks/useToolTask'
import { useBatchSlot } from '../../hooks/useBatchSlot'
import { shouldUseConservativeOcr } from '../../lib/device'
import { consumeCompareRestore, subscribeCompareRestore } from '../../lib/compareTaskRestore'
import { cancelOcr } from '../../lib/ocr'
import { compareDocuments } from './lib/align'
import {
  addCalibrationRule,
  clearCalibrationRules,
  loadCalibrationRules,
  saveCalibrationRules,
} from './lib/calibration'
import { extractDocument } from './lib/extract'
import type { ExtractProgress } from './lib/extract'
import {
  applyRoleOverrides,
  countDiffsByPage,
  filterDiffs,
  filterSuppressedDiffs,
  isFixedSymbolDiff,
  sortFilledFirst,
  type DiffFilter,
} from './lib/report'
import { makeFileStamp } from './lib/records'
import type { CalibrationRegion, CompareResult, DiffItem, DocumentData } from './types'
import { useCompareRecords, type CompareRecordsModel } from './useCompareRecords'

export type CompareLayout = 'split' | 'stacked'
export type { DiffFilter } from './lib/report'

export interface SourceDoc {
  path: string
  name: string
  bytes: Uint8Array | null
}

export interface CompareProgress {
  phase: 'read' | 'ocr' | 'compare'
  label: string
  done: number
  total: number
}

export interface FileCompareModel {
  fileA: SourceDoc | null
  fileB: SourceDoc | null
  result: CompareResult | null
  running: boolean
  cancelled: boolean
  progress: CompareProgress | null
  error: string
  layout: CompareLayout
  filter: DiffFilter
  zoom: number
  page: number
  selectedId: string | null
  focusToken: number
  visibleDiffs: DiffItem[]
  selectedDiff: DiffItem | null
  reportedDiffs: DiffItem[]
  pageDiffCounts: number[]
  calibrationRules: CalibrationRegion[]
  calibrationCount: number
  compareToken: number
  filledCount: number
  fixedCount: number
  exactCount: number
  ocrCount: number
  pendingOcrCount: number
  lowConfidenceCount: number
  uncertainMatchCount: number
  suppressFixedSymbolDiffs: boolean
  suppressScope: 'remember' | 'session'
  revealSuppressed: boolean
  roleOverrides: ReadonlyMap<string, boolean>
  fixedSymbolCount: number
  suppressedCount: number
  reviewedIds: ReadonlySet<string>
  highlightedCount: number
  records: CompareRecordsModel
  toggleRecording: () => void
  pickFile: (side: 'A' | 'B') => Promise<void>
  pickPair: () => Promise<void>
  swap: () => Promise<void>
  rerun: () => Promise<void>
  cancel: () => void
  reset: () => void
  setLayout: (layout: CompareLayout) => void
  setFilter: (filter: DiffFilter) => void
  setSuppressFixedSymbolDiffs: (next: boolean) => void
  setSuppressScope: (scope: 'remember' | 'session') => void
  setRevealSuppressed: (next: boolean) => void
  toggleRole: (id: string) => void
  toggleReviewed: (id: string) => void
  setZoom: (zoom: number) => void
  setPage: (page: number) => void
  selectDiff: (id: string) => void
  applyCalibration: (region: CalibrationRegion) => void
  clearCalibration: () => void
}

const LAYOUT_KEY = 'toolbox.compareLayout'
const SUPPRESS_FIXED_SYMBOL_KEY = 'toolbox.compareSuppressFixedSymbol'
const SERIAL_COMPARE_BYTES = 80 * 1024 * 1024

function initialLayout(): CompareLayout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'stacked' ? 'stacked' : 'split'
  } catch {
    return 'split'
  }
}

function initialSuppressFixedSymbol(): boolean {
  try {
    return localStorage.getItem(SUPPRESS_FIXED_SYMBOL_KEY) === '1'
  } catch {
    return false
  }
}

function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : ''
  if (/password|encrypt/i.test(message)) return '文件已加密，请先解除密码后再比对'
  if (/invalid pdf|structure|format/i.test(message)) return 'PDF 文件无法解析，请确认文件完整'
  if (/OCR/i.test(message)) {
    return /启动/.test(message) ? 'OCR 服务启动失败，请重试' : '图片文字识别未完成，请重试'
  }
  if (/渲染/.test(message)) return '页面渲染异常，请重试'
  return '比对失败，请确认两份文件均可正常打开后重试'
}

async function loadSource(info: PdfFileInfo): Promise<SourceDoc> {
  const bytes = await window.pdfApi.readPdf(info.path)
  if (!bytes) throw new Error('无法读取文件')
  return { path: info.path, name: info.name, bytes }
}

function newRunId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function isRestorableResult(value: unknown): value is CompareResult {
  if (!value || typeof value !== 'object') return false
  const result = value as Record<string, unknown>
  return typeof result.pageCount === 'number'
    && Array.isArray(result.pageSizesA)
    && Array.isArray(result.pageSizesB)
    && Array.isArray(result.pageNumbersA)
    && Array.isArray(result.pageNumbersB)
    && Array.isArray(result.diffs)
    && Array.isArray(result.pageDiffCounts)
}

async function extractPair(
  a: SourceDoc,
  b: SourceDoc,
  isCurrent: () => boolean,
  report?: (side: 'A' | 'B', progress: ExtractProgress) => void,
): Promise<{ a: DocumentData; b: DocumentData }> {
  const bytesA = a.bytes
  const bytesB = b.bytes
  if (!bytesA || !bytesB) throw new Error('文件内容缺失')
  const extractA = () => extractDocument(
    bytesA,
    a,
    (next) => { if (isCurrent()) report?.('A', next) },
    () => !isCurrent(),
  )
  const extractB = () => extractDocument(
    bytesB,
    b,
    (next) => { if (isCurrent()) report?.('B', next) },
    () => !isCurrent(),
  )
  const settle = async (extract: () => Promise<DocumentData>): Promise<PromiseSettledResult<DocumentData>> =>
    (await Promise.allSettled([extract()]))[0]
  const serialExtraction = shouldUseConservativeOcr() || bytesA.byteLength + bytesB.byteLength >= SERIAL_COMPARE_BYTES
  let resultA: PromiseSettledResult<DocumentData>
  let resultB: PromiseSettledResult<DocumentData>
  if (serialExtraction) {
    resultA = await settle(extractA)
    if (!isCurrent()) throw new DOMException('已取消比对', 'AbortError')
    resultB = await settle(extractB)
  } else {
    [resultA, resultB] = await Promise.all([settle(extractA), settle(extractB)])
  }
  if (!isCurrent()) throw new DOMException('已取消比对', 'AbortError')
  if (resultA.status === 'rejected') throw resultA.reason
  if (resultB.status === 'rejected') throw resultB.reason
  return { a: resultA.value, b: resultB.value }
}

export function useFileCompare(): FileCompareModel {
  const [fileA, setFileA] = useState<SourceDoc | null>(null)
  const [fileB, setFileB] = useState<SourceDoc | null>(null)
  const [result, setResult] = useState<CompareResult | null>(null)
  const [running, setRunning] = useState(false)
  const [cancelled, setCancelled] = useState(false)
  const [progress, setProgress] = useState<CompareProgress | null>(null)
  const [error, setError] = useState('')
  const [layout, setLayoutState] = useState<CompareLayout>(initialLayout)
  const [filter, setFilterState] = useState<DiffFilter>('all')
  const [reviewedIds, setReviewedIds] = useState<Set<string>>(() => new Set())
  const [suppressFixedSymbolDiffs, setSuppressFixedSymbolState] = useState(initialSuppressFixedSymbol)
  const [suppressScope, setSuppressScopeState] = useState<'remember' | 'session'>('remember')
  const [revealSuppressed, setRevealSuppressedState] = useState(false)
  const [roleOverrides, setRoleOverrides] = useState<Map<string, boolean>>(() => new Map())
  const [calibrationRules, setCalibrationRules] = useState<CalibrationRegion[]>(loadCalibrationRules)
  const calibrationRulesRef = useRef(calibrationRules)
  const docsRef = useRef<{ a: DocumentData; b: DocumentData } | null>(null)
  const [compareToken, setCompareToken] = useState(0)
  const [zoom, setZoomState] = useState(100)
  const [page, setPageState] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [focusToken, setFocusToken] = useState(0)
  const [taskRef, setTaskRef] = useState<{ id: string; label: string } | null>(null)
  const { slot, controls } = useBatchSlot()
  const runIdRef = useRef(0)
  const records = useCompareRecords()
  const {
    activeVersionId,
    clearActive,
    isRecording,
    recordActive,
    setRecording,
    updateActive,
  } = records

  const buildVersionInput = useCallback((
    a: SourceDoc,
    b: SourceDoc,
    nextResult: CompareResult,
    review: {
      reviewedIds: ReadonlySet<string>
      roleOverrides: ReadonlyMap<string, boolean>
      suppressFixedSymbolDiffs: boolean
    },
  ) => ({
    files: {
      a: makeFileStamp({
        path: a.path,
        name: a.name,
        size: a.bytes?.byteLength ?? 0,
        pageCount: nextResult.pageCountA,
      }),
      b: makeFileStamp({
        path: b.path,
        name: b.name,
        size: b.bytes?.byteLength ?? 0,
        pageCount: nextResult.pageCountB,
      }),
    },
    result: nextResult,
    review: {
      reviewedIds: [...review.reviewedIds],
      roleOverrides: [...review.roleOverrides.entries()],
      suppressFixedSymbolDiffs: review.suppressFixedSymbolDiffs,
    },
  }), [])

  const runCompare = useCallback(async (a: SourceDoc, b: SourceDoc) => {
    if (!a.bytes || !b.bytes) {
      setError('历史记录中的源文件已不可用，请重新选择文件后再比对')
      return
    }
    const runId = ++runIdRef.current
    const current = () => runIdRef.current === runId
    clearActive()
    setTaskRef(null)
    setRunning(true)
    setCancelled(false)
    setError('')
    setResult(null)
    docsRef.current = null
    setSelectedId(null)
    setReviewedIds(new Set())
    setRoleOverrides(new Map())
    setRevealSuppressedState(false)
    setFilterState('all')
    setPageState(1)
    setProgress({ phase: 'read', label: '读取并解析两份文件', done: 0, total: 1 })
    try {
      if (!await slot.enter()) return
      const { a: docA, b: docB } = await extractPair(
        a,
        b,
        current,
        (side, next) => {
          if (current()) setProgress({ ...next, label: `${side} · ${next.label}` })
        },
      )
      if (!current()) return
      setProgress({ phase: 'compare', label: '对齐字段并生成差异清单', done: 0, total: 1 })
      await new Promise((resolve) => window.setTimeout(resolve, 0))
      if (!current()) return
      docsRef.current = { a: docA, b: docB }
      const nextResult = compareDocuments(docA, docB, calibrationRulesRef.current)
      if (!current()) return
      setResult(nextResult)
      setCompareToken((value) => value + 1)
      if (isRecording()) {
        recordActive(buildVersionInput(a, b, nextResult, {
          reviewedIds: new Set(),
          roleOverrides: new Map(),
          suppressFixedSymbolDiffs,
        }))
      }
      const snapshotId = newRunId()
      try {
        const saved = await window.compareApi.saveRun({
          id: snapshotId,
          at: Date.now(),
          files: {
            a: makeFileStamp({ path: a.path, name: a.name, size: a.bytes.byteLength, pageCount: nextResult.pageCountA }),
            b: makeFileStamp({ path: b.path, name: b.name, size: b.bytes.byteLength, pageCount: nextResult.pageCountB }),
          },
          result: nextResult,
          review: { reviewedIds: [], roleOverrides: [], suppressFixedSymbolDiffs },
        })
        if (current() && saved?.ok) setTaskRef({ id: snapshotId, label: `${a.name} ↔ ${b.name}` })
      } catch {
        // 历史快照保存失败不影响本次比对结果。
      }
      if (!current()) return
      const reportable = suppressFixedSymbolDiffs
        ? filterSuppressedDiffs(nextResult.diffs)
        : nextResult.diffs
      const first = reportable[0]
      if (first) {
        setSelectedId(first.id)
        setPageState(first.page)
        setFocusToken((value) => value + 1)
      }
    } catch (cause) {
      if (current()) {
        const aborted = cause instanceof DOMException && cause.name === 'AbortError'
        if (!aborted) setError(friendlyError(cause))
      }
    } finally {
      slot.finish()
      if (current()) {
        setRunning(false)
        setProgress(null)
      }
    }
  }, [buildVersionInput, clearActive, isRecording, recordActive, slot, suppressFixedSymbolDiffs])

  const cancelCompare = useCallback(() => {
    if (!running) return
    runIdRef.current += 1
    slot.finish()
    cancelOcr()
    setTaskRef(null)
    setRunning(false)
    setProgress(null)
    setCancelled(true)
  }, [running, slot])

  const pickFile = useCallback(async (side: 'A' | 'B') => {
    if (running) return
    setCancelled(false)
    let picked: PdfFileInfo[]
    try {
      picked = await window.pdfApi.pickFiles()
    } catch {
      setError('无法打开文件选择器')
      return
    }
    if (!picked.length) return
    try {
      if (side === 'A') {
        const nextA = await loadSource(picked[0])
        let nextB = fileB
        if (picked[1] && !nextB) {
          nextB = await loadSource(picked[1])
          setFileB(nextB)
        }
        setFileA(nextA)
        setError('')
        if (nextB) await runCompare(nextA, nextB)
        else {
          runIdRef.current += 1
          clearActive()
          setResult(null)
          docsRef.current = null
          setSelectedId(null)
          setReviewedIds(new Set())
          setRoleOverrides(new Map())
          setRevealSuppressedState(false)
          setPageState(1)
        }
      } else {
        const nextB = await loadSource(picked[0])
        let nextA = fileA
        if (picked[1] && !nextA) {
          nextA = await loadSource(picked[1])
          setFileA(nextA)
        }
        setFileB(nextB)
        setError('')
        if (nextA) await runCompare(nextA, nextB)
        else {
          runIdRef.current += 1
          clearActive()
          setResult(null)
          docsRef.current = null
          setSelectedId(null)
          setReviewedIds(new Set())
          setRoleOverrides(new Map())
          setRevealSuppressedState(false)
          setPageState(1)
        }
      }
    } catch (cause) {
      setError(friendlyError(cause))
    }
  }, [clearActive, fileA, fileB, running, runCompare])

  const pickPair = useCallback(async () => {
    if (running) return
    setCancelled(false)
    let picked: PdfFileInfo[]
    try {
      picked = await window.pdfApi.pickFiles()
    } catch {
      setError('无法打开文件选择器')
      return
    }
    if (!picked.length) return
    try {
      if (picked.length >= 2) {
        const [a, b] = await Promise.all([loadSource(picked[0]), loadSource(picked[1])])
        setFileA(a)
        setFileB(b)
        setError('')
        await runCompare(a, b)
        return
      }
      const single = await loadSource(picked[0])
      if (!fileA) {
        setFileA(single)
        if (fileB) await runCompare(single, fileB)
      } else {
        setFileB(single)
        await runCompare(fileA, single)
      }
      setError('')
    } catch (cause) {
      setError(friendlyError(cause))
    }
  }, [fileA, fileB, running, runCompare])

  const swap = useCallback(async () => {
    if (running) return
    setCancelled(false)
    if (fileA && fileB) {
      if (!fileA.bytes || !fileB.bytes) {
        setError('历史记录中的源文件已不可用，请重新选择文件后再比对')
        return
      }
      setFileA(fileB)
      setFileB(fileA)
      await runCompare(fileB, fileA)
    } else if (fileA) {
      setFileB(fileA)
      setFileA(null)
      clearActive()
      setResult(null)
      docsRef.current = null
      setSelectedId(null)
      setReviewedIds(new Set())
      setRoleOverrides(new Map())
      setRevealSuppressedState(false)
    } else if (fileB) {
      setFileA(fileB)
      setFileB(null)
      clearActive()
      setResult(null)
      docsRef.current = null
      setSelectedId(null)
      setReviewedIds(new Set())
      setRoleOverrides(new Map())
      setRevealSuppressedState(false)
    }
  }, [clearActive, fileA, fileB, running, runCompare])

  const rerun = useCallback(async () => {
    if (running || !fileA || !fileB) return
    if (!fileA.bytes || !fileB.bytes) {
      setError('历史记录中的源文件已不可用，请重新选择文件后再比对')
      return
    }
    await runCompare(fileA, fileB)
  }, [fileA, fileB, running, runCompare])

  const receiveDrop = useCallback(async (incoming: PdfFileInfo[]) => {
    if (running || !incoming.length) return
    setCancelled(false)
    try {
      if (incoming.length >= 2) {
        const [a, b] = await Promise.all([loadSource(incoming[0]), loadSource(incoming[1])])
        setFileA(a)
        setFileB(b)
        setError('')
        await runCompare(a, b)
        return
      }
      const single = await loadSource(incoming[0])
      let nextA = fileA
      let nextB = fileB
      if (!nextA) {
        nextA = single
        setFileA(single)
      } else {
        nextB = single
        setFileB(single)
      }
      setError('')
      if (nextA && nextB) await runCompare(nextA, nextB)
    } catch (cause) {
      setError(friendlyError(cause))
    }
  }, [fileA, fileB, running, runCompare])

  useFileDrop('file-compare', running, receiveDrop, () => [fileA?.path, fileB?.path].filter((path): path is string => Boolean(path)))

  const reset = useCallback(() => {
    runIdRef.current += 1
    clearActive()
    setTaskRef(null)
    setFileA(null)
    setFileB(null)
    setResult(null)
    docsRef.current = null
    setRunning(false)
    setCancelled(false)
    setProgress(null)
    setError('')
    setFilterState('all')
    setReviewedIds(new Set())
    setRoleOverrides(new Map())
    setRevealSuppressedState(false)
    setPageState(1)
    setSelectedId(null)
  }, [clearActive])

  const restoreRun = useCallback(async (id: string) => {
    const wasRunning = running
    runIdRef.current += 1
    slot.finish()
    setRunning(false)
    setProgress(null)
    if (wasRunning) setCancelled(true)
    try {
      const response = await window.compareApi.restoreRun(id)
      if (!response?.ok || !response.run || !isRestorableResult(response.run.result)) {
        setError(response?.message || '历史比对记录不存在或已清理')
        return
      }
      const run = response.run
      const nextResult = run.result as CompareResult
      const bytesA = response.bytesA ?? null
      const bytesB = response.bytesB ?? null
      const nextA: SourceDoc = { path: run.files.a.path, name: run.files.a.name, bytes: bytesA }
      const nextB: SourceDoc = { path: run.files.b.path, name: run.files.b.name, bytes: bytesB }
      const missing = response.missing ?? []
      const token = ++runIdRef.current
      const current = () => runIdRef.current === token
      setFileA(nextA)
      setFileB(nextB)
      setResult(nextResult)
      setCompareToken((value) => value + 1)
      setCancelled(false)
      setError(missing.length
        ? `源文件已移动、删除或变更：${missing.map((side) =>
            `${side}（${side === 'A' ? run.files.a.name : run.files.b.name}）`).join('、')}。已展示历史比对结果，查看页面需重新选择文件。`
        : '')
      clearActive()
      docsRef.current = null
      setFilterState('all')
      setRevealSuppressedState(false)
      setReviewedIds(new Set(run.review.reviewedIds))
      setRoleOverrides(new Map(run.review.roleOverrides))
      setSuppressFixedSymbolState(run.review.suppressFixedSymbolDiffs)
      const reportable = run.review.suppressFixedSymbolDiffs
        ? filterSuppressedDiffs(nextResult.diffs)
        : nextResult.diffs
      const first = reportable[0]
      setSelectedId(first?.id ?? null)
      setPageState(first?.page ?? 1)
      setFocusToken((value) => value + 1)
      setTaskRef({ id: run.id, label: `${run.files.a.name} ↔ ${run.files.b.name}` })
      if (bytesA && bytesB) {
        void extractPair(nextA, nextB, current)
          .then((docs) => { if (current()) docsRef.current = docs })
          .catch(() => undefined)
      }
    } catch {
      setError('无法恢复历史比对记录')
    }
  }, [clearActive, running, slot])

  const restoreRef = useRef(restoreRun)
  restoreRef.current = restoreRun
  useEffect(() => {
    const pending = consumeCompareRestore()
    if (pending) void restoreRef.current(pending)
    return subscribeCompareRestore((id) => { void restoreRef.current(id) })
  }, [])

  useEffect(() => {
    if (!result) return
    updateActive(result, {
      reviewedIds: [...reviewedIds],
      roleOverrides: [...roleOverrides.entries()],
      suppressFixedSymbolDiffs,
    })
  }, [result, reviewedIds, roleOverrides, suppressFixedSymbolDiffs, updateActive])

  const toggleRecording = useCallback(() => {
    if (isRecording()) {
      setRecording(false)
      return
    }
    if (result && fileA && fileB && !activeVersionId) {
      recordActive(buildVersionInput(fileA, fileB, result, {
        reviewedIds,
        roleOverrides,
        suppressFixedSymbolDiffs,
      }))
    }
    setRecording(true)
  }, [
    activeVersionId,
    buildVersionInput,
    fileA,
    fileB,
    isRecording,
    recordActive,
    result,
    reviewedIds,
    roleOverrides,
    setRecording,
    suppressFixedSymbolDiffs,
  ])

  const setLayout = useCallback((next: CompareLayout) => {
    setLayoutState(next)
    try {
      localStorage.setItem(LAYOUT_KEY, next)
    } catch {
      // 仅记忆偏好，不影响本次比对。
    }
  }, [])

  const setPage = useCallback((next: number) => {
    setPageState((current) => {
      const max = Math.max(result?.pageCount ?? 0, 1)
      return next >= 1 && next <= max ? next : current
    })
  }, [result])

  const setZoom = useCallback((next: number) => {
    if (!Number.isFinite(next)) return
    setZoomState(Math.max(60, Math.min(240, next)))
  }, [])

  const rebuildResult = useCallback((nextRules: CalibrationRegion[]) => {
    const docs = docsRef.current
    if (!docs) return
    const nextResult = compareDocuments(docs.a, docs.b, nextRules)
    setResult(nextResult)
    const nextReported = suppressFixedSymbolDiffs && !revealSuppressed
      ? filterSuppressedDiffs(nextResult.diffs)
      : nextResult.diffs
    const nextVisible = filterDiffs(filter, nextReported, reviewedIds)
    if (selectedId && nextVisible.some((diff) => diff.id === selectedId)) return
    const first = nextVisible[0]
    if (first) {
      setSelectedId(first.id)
      setPageState(first.page)
      setFocusToken((value) => value + 1)
    } else {
      setSelectedId(null)
    }
  }, [filter, revealSuppressed, reviewedIds, selectedId, suppressFixedSymbolDiffs])

  const applyCalibration = useCallback((region: CalibrationRegion) => {
    const nextRules = addCalibrationRule(calibrationRulesRef.current, region)
    if (nextRules === calibrationRulesRef.current) return
    calibrationRulesRef.current = nextRules
    setCalibrationRules(nextRules)
    saveCalibrationRules(nextRules)
    rebuildResult(nextRules)
  }, [rebuildResult])

  const clearCalibration = useCallback(() => {
    if (!calibrationRulesRef.current.length) return
    calibrationRulesRef.current = []
    setCalibrationRules([])
    clearCalibrationRules()
    rebuildResult([])
  }, [rebuildResult])

  const effectiveDiffs = useMemo(() => {
    if (!result) return []
    return sortFilledFirst(applyRoleOverrides(result.diffs, roleOverrides))
  }, [result, roleOverrides])

  const reportedDiffs = useMemo(() => {
    if (!result) return []
    if (!suppressFixedSymbolDiffs || revealSuppressed) return effectiveDiffs
    return filterSuppressedDiffs(effectiveDiffs)
  }, [result, effectiveDiffs, suppressFixedSymbolDiffs, revealSuppressed])

  const setFilter = useCallback((next: DiffFilter) => {
    setFilterState(next)
    if (!result) return
    const nextVisible = filterDiffs(next, reportedDiffs, reviewedIds)
    if (selectedId && nextVisible.some((diff) => diff.id === selectedId)) return
    const first = nextVisible[0]
    if (first) {
      setSelectedId(first.id)
      setPageState(first.page)
      setFocusToken((value) => value + 1)
    } else {
      setSelectedId(null)
    }
  }, [result, reportedDiffs, reviewedIds, selectedId])

  const setSuppressFixedSymbolDiffs = useCallback((next: boolean) => {
    setSuppressFixedSymbolState(next)
    setRevealSuppressedState(false)
    if (suppressScope === 'remember') {
      try {
        localStorage.setItem(SUPPRESS_FIXED_SYMBOL_KEY, next ? '1' : '0')
      } catch {
        // 仅记忆偏好，不影响本次比对。
      }
    }
    if (!result) return
    const nextDiffs = next ? filterSuppressedDiffs(effectiveDiffs) : effectiveDiffs
    const nextVisible = filterDiffs(filter, nextDiffs, reviewedIds)
    if (selectedId && nextVisible.some((diff) => diff.id === selectedId)) return
    const firstVisible = nextVisible[0]
    if (firstVisible) {
      setSelectedId(firstVisible.id)
      setPageState(firstVisible.page)
      setFocusToken((value) => value + 1)
    } else {
      setSelectedId(null)
    }
  }, [effectiveDiffs, filter, result, reviewedIds, selectedId, suppressScope])

  const setSuppressScope = useCallback((scope: 'remember' | 'session') => {
    setSuppressScopeState(scope)
    if (scope !== 'remember') return
    try {
      localStorage.setItem(SUPPRESS_FIXED_SYMBOL_KEY, suppressFixedSymbolDiffs ? '1' : '0')
    } catch {
      // 仅记忆偏好，不影响本次比对。
    }
  }, [suppressFixedSymbolDiffs])

  const setRevealSuppressed = useCallback((next: boolean) => {
    setRevealSuppressedState(next && suppressFixedSymbolDiffs)
  }, [suppressFixedSymbolDiffs])

  const toggleRole = useCallback((id: string) => {
    if (!result) return
    const target = effectiveDiffs.find((diff) => diff.id === id)
    const original = result.diffs.find((diff) => diff.id === id)
    if (!target || !original) return
    const nextValue = !target.isFilled
    const next = new Map(roleOverrides)
    if (original.isFilled === nextValue) next.delete(id)
    else next.set(id, nextValue)
    setRoleOverrides(next)
    const nextDiffs = sortFilledFirst(applyRoleOverrides(result.diffs, next))
    const nextReported = suppressFixedSymbolDiffs && !revealSuppressed
      ? filterSuppressedDiffs(nextDiffs)
      : nextDiffs
    const nextVisible = filterDiffs(filter, nextReported, reviewedIds)
    if (selectedId && nextVisible.some((diff) => diff.id === selectedId)) return
    const first = nextVisible[0]
    if (first) {
      setSelectedId(first.id)
      setPageState(first.page)
      setFocusToken((value) => value + 1)
    } else {
      setSelectedId(null)
    }
  }, [effectiveDiffs, filter, result, revealSuppressed, reviewedIds, roleOverrides, selectedId, suppressFixedSymbolDiffs])

  const toggleReviewed = useCallback((id: string) => {
    const adding = !reviewedIds.has(id)
    const next = new Set(reviewedIds)
    if (adding) next.add(id)
    else next.delete(id)
    setReviewedIds(next)
    if (!result) return
    const nextVisible = filterDiffs(filter, reportedDiffs, next)
    if (selectedId && nextVisible.some((diff) => diff.id === selectedId)) return
    const first = nextVisible[0]
    if (first) {
      setSelectedId(first.id)
      setPageState(first.page)
      setFocusToken((value) => value + 1)
    } else {
      setSelectedId(null)
    }
  }, [filter, result, reportedDiffs, reviewedIds, selectedId])

  const selectDiff = useCallback((id: string) => {
    const item = reportedDiffs.find((diff) => diff.id === id)
    if (!item) return
    setSelectedId(id)
    setPageState(item.page)
    setFocusToken((value) => value + 1)
  }, [reportedDiffs])

  const visibleDiffs = useMemo(() => {
    if (!result) return []
    return filterDiffs(filter, reportedDiffs, reviewedIds)
  }, [filter, result, reportedDiffs, reviewedIds])

  const selectedDiff = useMemo(
    () => reportedDiffs.find((diff) => diff.id === selectedId) ?? null,
    [reportedDiffs, selectedId],
  )

  const pageDiffCounts = useMemo(() => {
    return countDiffsByPage(reportedDiffs, result?.pageCount ?? 0)
  }, [reportedDiffs, result?.pageCount])

  const filledCount = reportedDiffs.filter((diff) => diff.isFilled).length
  const fixedCount = reportedDiffs.length - filledCount
  const exactCount = reportedDiffs.filter((diff) => !diff.hasOcr).length
  const ocrCount = reportedDiffs.filter((diff) => diff.hasOcr).length
  const pendingOcrCount = reportedDiffs.filter((diff) => diff.hasOcr && !reviewedIds.has(diff.id)).length
  const lowConfidenceCount = reportedDiffs.filter((diff) => diff.lowConfidence).length
  const uncertainMatchCount = reportedDiffs.filter((diff) => diff.matchUncertain).length
  const highlightedCount = reportedDiffs.filter((diff) => diff.highlighted).length
  const fixedSymbolCount = result ? effectiveDiffs.filter(isFixedSymbolDiff).length : 0
  const suppressedCount = suppressFixedSymbolDiffs ? fixedSymbolCount : 0

  useToolTask('file-compare', {
    queueState: controls.queueState,
    running,
    cancel: running ? cancelCompare : undefined,
    done: progress?.done,
    total: progress?.total,
    detail: progress?.label ?? (cancelled ? '已取消比对' : undefined),
    phase: running ? 'processing' : undefined,
    outcome: cancelled ? 'cancelled' : error ? 'failed' : result ? 'success' : undefined,
    ref: taskRef?.id,
    subtitle: taskRef?.label,
  })

  return {
    fileA,
    fileB,
    result,
    running,
    cancelled,
    progress,
    error,
    layout,
    filter,
    zoom,
    page,
    selectedId,
    focusToken,
    visibleDiffs,
    selectedDiff,
    reportedDiffs,
    pageDiffCounts,
    calibrationRules,
    calibrationCount: calibrationRules.length,
    compareToken,
    filledCount,
    fixedCount,
    exactCount,
    ocrCount,
    pendingOcrCount,
    lowConfidenceCount,
    uncertainMatchCount,
    suppressFixedSymbolDiffs,
    suppressScope,
    revealSuppressed,
    roleOverrides,
    fixedSymbolCount,
    suppressedCount,
    reviewedIds,
    highlightedCount,
    records,
    toggleRecording,
    pickFile,
    pickPair,
    swap,
    rerun,
    cancel: cancelCompare,
    reset,
    setLayout,
    setFilter,
    setSuppressFixedSymbolDiffs,
    setSuppressScope,
    setRevealSuppressed,
    toggleRole,
    toggleReviewed,
    setZoom,
    setPage,
    selectDiff,
    applyCalibration,
    clearCalibration,
  }
}
