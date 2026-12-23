import { useCallback, useMemo, useRef, useState } from 'react'
import type { PdfFileInfo } from '../../shared/types'
import { compareDocuments } from './lib/align'
import { extractDocument } from './lib/extract'
import type { CompareResult, DiffItem } from './types'

export type CompareLayout = 'split' | 'stacked'
export type DiffFilter = 'all' | 'filled' | 'fixed' | 'exact' | 'pending'

export interface SourceDoc {
  path: string
  name: string
  bytes: Uint8Array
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
  filledCount: number
  fixedCount: number
  exactCount: number
  ocrCount: number
  pendingOcrCount: number
  reviewedIds: ReadonlySet<string>
  highlightedCount: number
  pickFile: (side: 'A' | 'B') => Promise<void>
  pickPair: () => Promise<void>
  swap: () => Promise<void>
  rerun: () => Promise<void>
  reset: () => void
  setLayout: (layout: CompareLayout) => void
  setFilter: (filter: DiffFilter) => void
  toggleReviewed: (id: string) => void
  setZoom: (zoom: number) => void
  setPage: (page: number) => void
  selectDiff: (id: string) => void
}

const LAYOUT_KEY = 'toolbox.compareLayout'

function initialLayout(): CompareLayout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'stacked' ? 'stacked' : 'split'
  } catch {
    return 'split'
  }
}

function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : ''
  if (/password|encrypt/i.test(message)) return '文件已加密，请先解除密码后再比对'
  if (/invalid pdf|structure|format/i.test(message)) return 'PDF 文件无法解析，请确认文件完整'
  return '比对失败，请确认两份文件均可正常打开后重试'
}

async function loadSource(info: PdfFileInfo): Promise<SourceDoc> {
  const bytes = await window.pdfApi.readPdf(info.path)
  if (!bytes) throw new Error('无法读取文件')
  return { path: info.path, name: info.name, bytes }
}

export function useFileCompare(): FileCompareModel {
  const [fileA, setFileA] = useState<SourceDoc | null>(null)
  const [fileB, setFileB] = useState<SourceDoc | null>(null)
  const [result, setResult] = useState<CompareResult | null>(null)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<CompareProgress | null>(null)
  const [error, setError] = useState('')
  const [layout, setLayoutState] = useState<CompareLayout>(initialLayout)
  const [filter, setFilterState] = useState<DiffFilter>('all')
  const [reviewedIds, setReviewedIds] = useState<Set<string>>(() => new Set())
  const [zoom, setZoomState] = useState(100)
  const [page, setPageState] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [focusToken, setFocusToken] = useState(0)
  const runIdRef = useRef(0)

  const runCompare = useCallback(async (a: SourceDoc, b: SourceDoc) => {
    const runId = ++runIdRef.current
    const current = () => runIdRef.current === runId
    setRunning(true)
    setError('')
    setResult(null)
    setSelectedId(null)
    setReviewedIds(new Set())
    setFilterState('all')
    setPageState(1)
    setProgress({ phase: 'read', label: '读取并解析两份文件', done: 0, total: 1 })
    try {
      const [resultA, resultB] = await Promise.allSettled([
        extractDocument(a.bytes, a, (next) => {
          if (current()) setProgress({ ...next, label: `A · ${next.label}` })
        }),
        extractDocument(b.bytes, b, (next) => {
          if (current()) setProgress({ ...next, label: `B · ${next.label}` })
        }),
      ])
      if (!current()) return
      if (resultA.status === 'rejected') throw resultA.reason
      if (resultB.status === 'rejected') throw resultB.reason
      const docA = resultA.value
      const docB = resultB.value
      setProgress({ phase: 'compare', label: '对齐字段并生成差异清单', done: 0, total: 1 })
      await new Promise((resolve) => window.setTimeout(resolve, 0))
      if (!current()) return
      const nextResult = compareDocuments(docA, docB)
      if (!current()) return
      setResult(nextResult)
      const first = nextResult.diffs[0]
      if (first) {
        setSelectedId(first.id)
        setPageState(first.page)
        setFocusToken((value) => value + 1)
      }
    } catch (cause) {
      if (current()) setError(friendlyError(cause))
    } finally {
      if (current()) {
        setRunning(false)
        setProgress(null)
      }
    }
  }, [])

  const pickFile = useCallback(async (side: 'A' | 'B') => {
    if (running) return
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
          setResult(null)
          setSelectedId(null)
          setReviewedIds(new Set())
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
          setResult(null)
          setSelectedId(null)
          setReviewedIds(new Set())
          setPageState(1)
        }
      }
    } catch (cause) {
      setError(friendlyError(cause))
    }
  }, [fileA, fileB, running, runCompare])

  const pickPair = useCallback(async () => {
    if (running) return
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
    if (fileA && fileB) {
      setFileA(fileB)
      setFileB(fileA)
      await runCompare(fileB, fileA)
    } else if (fileA) {
      setFileB(fileA)
      setFileA(null)
      setResult(null)
      setSelectedId(null)
      setReviewedIds(new Set())
    } else if (fileB) {
      setFileA(fileB)
      setFileB(null)
      setResult(null)
      setSelectedId(null)
      setReviewedIds(new Set())
    }
  }, [fileA, fileB, running, runCompare])

  const rerun = useCallback(async () => {
    if (running || !fileA || !fileB) return
    await runCompare(fileA, fileB)
  }, [fileA, fileB, running, runCompare])

  const reset = useCallback(() => {
    runIdRef.current += 1
    setFileA(null)
    setFileB(null)
    setResult(null)
    setRunning(false)
    setProgress(null)
    setError('')
    setFilterState('all')
    setReviewedIds(new Set())
    setPageState(1)
    setSelectedId(null)
  }, [])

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
    setZoomState(Math.max(60, Math.min(240, Math.round(next))))
  }, [])

  const setFilter = useCallback((next: DiffFilter) => {
    setFilterState(next)
    if (next !== 'pending' || !result) return
    const pending = result.diffs.filter((diff) => diff.hasOcr && !reviewedIds.has(diff.id))
    if (pending.length && !pending.some((diff) => diff.id === selectedId)) {
      const first = pending[0]
      setSelectedId(first.id)
      setPageState(first.page)
      setFocusToken((value) => value + 1)
    }
  }, [result, reviewedIds, selectedId])

  const toggleReviewed = useCallback((id: string) => {
    const adding = !reviewedIds.has(id)
    const next = new Set(reviewedIds)
    if (adding) next.add(id)
    else next.delete(id)
    setReviewedIds(next)
    if (!adding || filter !== 'pending' || !result) return
    const nextItem = result.diffs.find((diff) => diff.hasOcr && !next.has(diff.id))
    if (!nextItem) return
    setSelectedId(nextItem.id)
    setPageState(nextItem.page)
    setFocusToken((value) => value + 1)
  }, [filter, result, reviewedIds])

  const selectDiff = useCallback((id: string) => {
    const item = result?.diffs.find((diff) => diff.id === id)
    if (!item) return
    setSelectedId(id)
    setPageState(item.page)
    setFocusToken((value) => value + 1)
  }, [result])

  const visibleDiffs = useMemo(() => {
    if (!result) return []
    if (filter === 'all') return result.diffs
    if (filter === 'exact') return result.diffs.filter((diff) => !diff.hasOcr)
    if (filter === 'pending') return result.diffs.filter((diff) => diff.hasOcr && !reviewedIds.has(diff.id))
    return result.diffs.filter((diff) => (filter === 'filled' ? diff.isFilled : !diff.isFilled))
  }, [filter, result, reviewedIds])

  const selectedDiff = useMemo(
    () => result?.diffs.find((diff) => diff.id === selectedId) ?? null,
    [result, selectedId],
  )

  const filledCount = result ? result.diffs.filter((diff) => diff.isFilled).length : 0
  const fixedCount = result ? result.diffs.length - filledCount : 0
  const exactCount = result ? result.diffs.filter((diff) => !diff.hasOcr).length : 0
  const ocrCount = result ? result.diffs.filter((diff) => diff.hasOcr).length : 0
  const pendingOcrCount = result
    ? result.diffs.filter((diff) => diff.hasOcr && !reviewedIds.has(diff.id)).length
    : 0
  const highlightedCount = result ? result.diffs.filter((diff) => diff.highlighted).length : 0

  return {
    fileA,
    fileB,
    result,
    running,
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
    filledCount,
    fixedCount,
    exactCount,
    ocrCount,
    pendingOcrCount,
    reviewedIds,
    highlightedCount,
    pickFile,
    pickPair,
    swap,
    rerun,
    reset,
    setLayout,
    setFilter,
    toggleReviewed,
    setZoom,
    setPage,
    selectDiff,
  }
}
