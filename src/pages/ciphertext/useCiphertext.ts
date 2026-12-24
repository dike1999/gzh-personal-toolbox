import { useEffect, useRef, useState } from 'react'
import type { CiphertextPageResult, CiphertextPreview } from '../../shared/types'
import { previewPdf } from './lib/processor'
import type { CiphertextOptions } from './lib/processor'
import { useCiphertextJobs } from './useCiphertextJobs'
import { usePreference } from '../../hooks/usePreference'
import { useUndoRedo } from '../../hooks/useUndoRedo'
import { useFileDrop, mergeFiles } from '../../hooks/useFileQueue'

export interface CiphertextFileItem {
  path: string
  name: string
  status: 'pending' | 'running' | 'done' | 'error' | 'cancelled' | 'warning' | 'skipped'
  pages: CiphertextPageResult[]
  outputPath: string
  error: string
}

export interface CiphertextModel {
  files: CiphertextFileItem[]
  standardColumn: boolean
  resultNumbers: boolean
  ocr: boolean
  ratio: number
  outputSuffix: string
  startPage: number
  endPage: number
  overrides: Record<string, boolean>
  analyses: Record<string, { kind: 'text' | 'ocr'; standard: boolean }>
  stampPages: Record<string, number>
  columnWidths: Record<string, { x0: number; x1: number }>
  pageCursors: Record<string, number>
  totalPages: Record<string, number>
  templatePages: Record<string, number>
  manualRanges: Record<string, { x0: number; x1: number }>
  manualRects: Record<string, Array<{ x0: number; y0: number; x1: number; y1: number }>>
  skipPages: Record<string, boolean>
  rectTemplates: Record<string, number>
  manualModes: Record<string, boolean>
  forceStandardModes: Record<string, boolean>
  running: boolean
  progress: string
  issues: Record<string, string>
  cancelling: boolean
  retry: () => void
  previews: CiphertextPreview[]
  setStandardColumn: (value: boolean) => void
  setResultNumbers: (value: boolean) => void
  setOcr: (value: boolean) => void
  setRatio: (value: number) => void
  setOutputSuffix: (value: string) => void
  applyPreset: (value: CiphertextPreset) => void
  setStartPage: (value: number) => void
  setEndPage: (value: number) => void
  toggleKeep: (filePath: string, page: number) => void
  setTemplatePage: (filePath: string, page: number) => void
  setManualRange: (filePath: string, page: number, x0: number, x1: number) => void
  addRect: (
    filePath: string,
    page: number,
    rect: { x0: number; y0: number; x1: number; y1: number },
  ) => void
  clearRects: (filePath: string, page: number) => void
  clearPage: (filePath: string, page: number) => void
  toggleSkipPage: (filePath: string, page: number) => void
  setRectTemplatePage: (filePath: string, page: number) => void
  toggleManualMode: (filePath: string) => void
  toggleForceStandard: (filePath: string) => void
  previewFile: (path: string) => void
  viewPage: (filePath: string, page: number) => Promise<void>
  preview: () => Promise<void>
  rework: (filePath: string) => void
  cancel: () => void
  pickFiles: () => Promise<void>
  pickFolder: () => Promise<void>
  clear: () => void
  remove: (path: string) => void
  run: () => Promise<void>
  showInFolder: (path: string) => Promise<void>
}

export interface CiphertextPreset {
  standardColumn: boolean
  resultNumbers: boolean
  ocr: boolean
  ratio: number
  outputSuffix: string
  startPage: number
  endPage: number
}

function fileName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() ?? filePath
}

export function useCiphertext(): CiphertextModel {
  const [files, setFiles] = useState<CiphertextFileItem[]>([])
  const [standardColumn, setStandardColumn] = useState(true)
  const [resultNumbers, setResultNumbers] = useState(true)
  const [ocr, setOcr] = useState(true)
  const [ratio, setRatio] = usePreference('ciphertext.ratio', 0.6)
  const [outputSuffix, setOutputSuffix] = useState('-遮盖版')
  const [startPage, setStartPage] = useState(0)
  const [endPage, setEndPage] = useState(0)
  const [overrides, setOverrides] = useState<Record<string, boolean>>({})
  const [issues, setIssues] = useState<Record<string, string>>({})
  const [previews, setPreviews] = useState<CiphertextPreview[]>([])
  const [analyses, setAnalyses] = useState<
    Record<string, { kind: 'text' | 'ocr'; standard: boolean }>
  >({})
  const [stampPages, setStampPages] = useState<Record<string, number>>({})
  const [columnWidths, setColumnWidths] = useState<
    Record<string, { x0: number; x1: number }>
  >({})
  const [pageCursors, setPageCursors] = useState<Record<string, number>>({})
  const [totalPages, setTotalPages] = useState<Record<string, number>>({})
  const [templatePages, setTemplatePages] = useState<Record<string, number>>({})
  const [manualRanges, setManualRanges] = useState<
    Record<string, { x0: number; x1: number }>
  >({})
  const [manualRects, setManualRects] = useState<
    Record<string, Array<{ x0: number; y0: number; x1: number; y1: number }>>
  >({})
  const [skipPages, setSkipPages] = useState<Record<string, boolean>>({})
  const [rectTemplates, setRectTemplates] = useState<Record<string, number>>({})
  const [manualModes, setManualModes] = useState<Record<string, boolean>>({})
  const [forceStandardModes, setForceStandardModes] = useState<Record<string, boolean>>({})
  const [plans, setPlans] = useState<
    Record<
      string,
      Array<{
        page: number
        boxes: Array<{ x0: number; y0: number; x1: number; y1: number }>
        keepBoxes: Array<{ x0: number; y0: number; x1: number; y1: number }>
      }>
    >
  >({})
  const [refresh, setRefresh] = useState<{ path: string; page?: number }>()
  const refreshId = useRef(0)
  const [refreshing, setRefreshing] = useState(false)
  const [previewError, setPreviewError] = useState('')
  const undo = useUndoRedo('ciphertext')

  const pageRange =
    startPage > 0 || endPage > 0
      ? { start: startPage, end: endPage }
      : undefined

  function keepPagesFor(filePath: string): number[] {
    return Object.entries(overrides)
      .filter(([key, keep]) => keep && key.startsWith(`${filePath}:`))
      .map(([key]) => Number(key.split(':').pop()))
  }

  function skippedPagesFor(filePath: string): number[] {
    return Object.entries(skipPages)
      .filter(([key, skipped]) => skipped && key.startsWith(`${filePath}:`))
      .map(([key]) => Number(key.split(':').pop()))
  }

  function forcedStandardPagesFor(filePath: string): number[] {
    if (!forceStandardModes[filePath]) return []
    return Array.from({ length: totalPages[filePath] ?? 0 }, (_, index) => index + 1)
  }

  function rangeOverridesFor(filePath: string) {
    const ranges: Record<number, { x0: number; x1: number }> = {}
    const templatePage = templatePages[filePath]
    const template = manualRanges[`${filePath}:${templatePage}`] ??
      plans[filePath]?.find(item => item.page === templatePage)?.boxes[0]
    for (let page = 1; page <= (totalPages[filePath] ?? 0); page++) {
      const range = manualRanges[`${filePath}:${page}`]
      if (range) ranges[page] = range
      else if (templatePage && page >= templatePage && template) {
        ranges[page] = { x0: template.x0, x1: template.x1 }
      }
    }
    return ranges
  }

  function rectOverridesFor(
    filePath: string,
  ): Record<number, Array<{ x0: number; y0: number; x1: number; y1: number }>> {
    const overrides: Record<
      number,
      Array<{ x0: number; y0: number; x1: number; y1: number }>
    > = {}
    const templatePage = rectTemplates[filePath]
    const templateRects = manualRects[`${filePath}:${templatePage}`]
    const manualMode = manualModes[filePath]
    if (manualMode === false && analyses[filePath]?.standard) return overrides
    const total = totalPages[filePath] ?? 0
    for (let page = 1; page <= total; page += 1) {
      const own = manualRects[`${filePath}:${page}`]
      if (own) {
        overrides[page] = own
      } else if (skipPages[`${filePath}:${page}`]) {
        overrides[page] = []
      } else if (templatePage && page >= templatePage && templateRects) {
        overrides[page] = templateRects
      } else if (manualMode) {
        overrides[page] = []
      }
    }
    return overrides
  }

  function addPaths(paths: string[]) {
    setFiles((current) => {
      const added = paths
        .filter(filePath => /\.pdf$/i.test(filePath))
        .map((filePath) => ({
          path: filePath,
          name: fileName(filePath),
          status: 'pending' as const,
          pages: [],
          outputPath: '',
          error: '',
        }))
      return mergeFiles(current, added)
    })
  }

  async function pickFiles() {
    const picked = await window.ciphertextApi.pickFiles()
    addPaths(picked.map((item) => item.path))
  }

  async function pickFolder() {
    const picked = await window.ciphertextApi.pickFolder()
    if (picked.canceled) return
    const paths = await window.ciphertextApi.listPdfs(picked.path)
    addPaths(paths)
  }

  function updateItem(path: string, patch: Partial<CiphertextFileItem>) {
    setFiles((current) =>
      current.map((item) => (item.path === path ? { ...item, ...patch } : item)),
    )
  }

  function optionsFor(path: string): CiphertextOptions {
    return {
      standardColumn, resultNumbers, ocr, ratio, pageRange,
      keepPages: keepPagesFor(path),
      skipPages: skippedPagesFor(path),
      forceStandardPages: forcedStandardPagesFor(path),
      rangeOverrides: rangeOverridesFor(path),
      rectOverrides: rectOverridesFor(path),
    }
  }

  function applyPreset(value: CiphertextPreset) {
    const previous: CiphertextPreset = { standardColumn, resultNumbers, ocr, ratio, outputSuffix, startPage, endPage }
    const apply = (next: CiphertextPreset) => {
      setStandardColumn(next.standardColumn); setResultNumbers(next.resultNumbers); setOcr(next.ocr)
      setRatio(next.ratio); setOutputSuffix(next.outputSuffix); setStartPage(next.startPage); setEndPage(next.endPage)
    }
    apply(value)
    undo.push({ label: '应用密文预设', undo: () => apply(previous), redo: () => apply(value) })
  }

  async function generate(file: CiphertextFileItem, stopped: () => boolean, focusPage?: number) {
    const data = await window.ciphertextApi.readFile(file.path)
    if (stopped()) return
    const result = await previewPdf(data, optionsFor(file.path), 4, stopped, focusPage)
    if (stopped()) return
    const path = file.path
    setPreviews(current => [...current.filter(item => item.filePath !== path),
      { filePath: path, pages: result.previews }].slice(-8))
    setIssues(current => {
      const next = { ...current }
      for (const entry of result.pages) {
        next[`${path}:${entry.page}`] = entry.modified ? '' : entry.note
      }
      return next
    })
    setPlans(current => {
      const pages = new Set(result.pages.map(item => item.page))
      return { ...current, [path]: [...(current[path] ?? []).filter(plan => !pages.has(plan.page)), ...result.plans] }
    })
    const firstBox = result.plans[0]?.boxes[0]
    if (firstBox) setColumnWidths(current => ({ ...current, [path]: firstBox }))
    setStampPages(current => ({ ...current, [path]: result.stampPage ?? 0 }))
    setTotalPages(current => ({ ...current, [path]: result.totalPages }))
    setPageCursors(current => ({ ...current, [path]: result.previews[0]?.page ?? 1 }))
    setAnalyses(current => ({
      ...current, [path]: {
        kind: result.scanned ? 'ocr' : 'text',
        standard: result.pages.some(page => page.standardColumn) ||
          Boolean(current[path]?.standard && (focusPage || manualModes[path])),
      },
    }))
    if (result.pages.some(page => page.note.includes('OCR 失败'))) {
      setPreviewError('部分页面 OCR 失败，输出前请先重试或手动遮盖')
    }
  }

  const jobs = useCiphertextJobs({ files, optionsFor, updateItem, outputSuffix, generate })
  const running = jobs.running || refreshing
  useFileDrop('ciphertext', running, incoming => addPaths(incoming.map(file => file.path)), () => files.map((file) => file.path))

  // 合并快速翻页和拖动操作，过期预览不得覆盖新的参数或复活已移除文件。
  const generateRef = useRef(generate)
  generateRef.current = generate
  useEffect(() => {
    if (!refresh) return
    const id = ++refreshId.current
    const stopped = () => id !== refreshId.current
    const timeout = window.setTimeout(async () => {
      const file = files.find(item => item.path === refresh.path)
      try {
        if (file) await generateRef.current(file, stopped, refresh.page)
      } catch (error) {
        if (!stopped()) {
          setPreviewError((error as Error).message)
          setPreviews(current => current.filter(item => item.filePath !== refresh.path))
        }
      } finally {
        if (!stopped()) {
          setRefreshing(false)
          setRefresh(undefined)
        }
      }
    }, 100)
    return () => {
      window.clearTimeout(timeout)
      refreshId.current = id + 1
    }
  }, [refresh, files])

  function refreshFile(path: string, page?: number) {
    if (jobs.running) return
    setPreviewError('')
    setRefreshing(true)
    setRefresh({ path, page })
  }

  async function viewPage(path: string, page: number) {
    if (page < 1 || page > totalPages[path]) return
    setPageCursors(current => ({ ...current, [path]: page }))
    refreshFile(path, page)
  }

  function invalidate() {
    setPreviews([])
    setIssues({})
    setPreviewError('')
  }

  function toggleKeep(filePath: string, page: number) {
    const key = `${filePath}:${page}`
    setOverrides(current => ({ ...current, [key]: !current[key] }))
    refreshFile(filePath, page)
  }

  function setTemplatePage(filePath: string, page: number) {
    setTemplatePages((current) => ({ ...current, [filePath]: page }))
    refreshFile(filePath, page || pageCursors[filePath])
  }

  function setManualRange(filePath: string, page: number, x0: number, x1: number) {
    setManualRanges((current) => ({
      ...current,
      [`${filePath}:${page}`]: { x0: Math.min(x0, x1), x1: Math.max(x0, x1) },
    }))
    refreshFile(filePath, page)
  }

  function addRect(
    filePath: string,
    page: number,
    rect: { x0: number; y0: number; x1: number; y1: number },
  ) {
    const key = `${filePath}:${page}`
    if (manualModes[filePath] === false) setManualModes(current => ({ ...current, [filePath]: true }))
    const previous = manualRects[key] ?? []
    const next = [...previous, rect]
    setManualRects((current) => ({
      ...current,
      [key]: next,
    }))
    setSkipPages((current) => ({ ...current, [key]: false }))
    setOverrides(current => ({ ...current, [key]: false }))
    refreshFile(filePath, page)
  }

  function clearRects(filePath: string, page: number) {
    const key = `${filePath}:${page}`
    setManualRects((current) => ({ ...current, [key]: [] }))
  }

  function clearPage(filePath: string, page: number) {
    const key = `${filePath}:${page}`
    setManualRects((current) => ({ ...current, [key]: [] }))
    setSkipPages((current) => ({ ...current, [key]: true }))
    refreshFile(filePath, page)
  }

  function toggleSkipPage(filePath: string, page: number) {
    const key = `${filePath}:${page}`
    const next = !skipPages[key]
    setSkipPages((current) => ({ ...current, [key]: next }))
    refreshFile(filePath, page)
  }

  function setRectTemplatePage(filePath: string, page: number) {
    setRectTemplates((current) => ({ ...current, [filePath]: page }))
    refreshFile(filePath, page || pageCursors[filePath])
  }

  function toggleManualMode(filePath: string) {
    setManualModes((current) => ({ ...current, [filePath]: !current[filePath] }))
    refreshFile(filePath, pageCursors[filePath])
  }

  function toggleForceStandard(filePath: string) {
    setForceStandardModes((current) => ({
      ...current,
      [filePath]: !current[filePath],
    }))
    refreshFile(filePath, pageCursors[filePath])
  }

  function rework(filePath: string) {
    if (running) return
    updateItem(filePath, {
      status: 'pending',
      pages: [],
      outputPath: '',
      error: '',
    })
    setPreviews((current) => current.filter((item) => item.filePath !== filePath))
  }

  return {
    files,
    standardColumn,
    resultNumbers,
    ocr,
    ratio,
    outputSuffix,
    startPage,
    endPage,
    overrides,
    analyses,
    stampPages,
    columnWidths,
    pageCursors,
    totalPages,
    templatePages,
    manualRanges,
    manualRects,
    skipPages,
    rectTemplates,
    manualModes,
    forceStandardModes,
    running,
    issues,
    progress: refreshing ? '正在更新预览…' : jobs.running ? jobs.progress : previewError || jobs.progress,
    cancelling: jobs.cancelling,
    retry: jobs.retry,
    previews,
    setStandardColumn: value => { setStandardColumn(value); invalidate() },
    setResultNumbers: value => { setResultNumbers(value); invalidate() },
    setOcr: value => { setOcr(value); invalidate() },
    setRatio: value => { setRatio(value); invalidate() },
    setOutputSuffix,
    applyPreset,
    setStartPage: value => { setStartPage(value); invalidate() },
    setEndPage: value => { setEndPage(value); invalidate() },
    toggleKeep,
    setTemplatePage,
    setManualRange,
    addRect,
    clearRects,
    clearPage,
    toggleSkipPage,
    setRectTemplatePage,
    toggleManualMode,
    toggleForceStandard,
    previewFile: path => {
      refreshFile(path, pageCursors[path])
      document.querySelector('.cipher-scroll')?.scrollTo({ top: 0 })
    },
    viewPage,
    preview: () => {
      invalidate()
      return jobs.preview()
    },
    rework,
    cancel: () => {
      if (refreshing) {
        refreshId.current++
        setRefresh(undefined)
        setRefreshing(false)
        invalidate()
      } else jobs.cancel()
    },
    pickFiles,
    pickFolder,
    clear: () => {
      if (running) return
      setFiles([])
      setForceStandardModes({})
      invalidate()
      jobs.reset()
      setPlans({})
      setAnalyses({})
      setStampPages({})
      setColumnWidths({})
      setPageCursors({})
      setTotalPages({})
      setOverrides({})
      setManualRanges({})
      setManualRects({})
      setSkipPages({})
      setRectTemplates({})
      setManualModes({})
      setTemplatePages({})
      setStartPage(0)
      setEndPage(0)
    },
    remove: (path: string) => {
      if (running) return
      const previousFiles = files
      const nextFiles = files.filter((item) => item.path !== path)
      undo.push({
        label: '移除密文文件',
        undo: () => setFiles(previousFiles),
        redo: () => setFiles(nextFiles),
      })
      setFiles((current) => current.filter((item) => item.path !== path))
      setPreviews((current) => current.filter((item) => item.filePath !== path))
      const strip = <T,>(values: Record<string, T>) => Object.fromEntries(
        Object.entries(values).filter(([key]) => key !== path && !key.startsWith(path + ':')),
      )
      setPlans(strip)
      setIssues(strip)
      setAnalyses(strip)
      setStampPages(strip)
      setTotalPages(strip)
      setPageCursors(strip)
      setColumnWidths(strip)
      setOverrides(strip)
      setManualRects(strip)
      setManualRanges(strip)
      setSkipPages(strip)
      setRectTemplates(strip)
      setTemplatePages(strip)
      setManualModes(strip)
      setForceStandardModes(strip)
    },
    run: () => {
      setPreviewError('')
      return jobs.run()
    },
    showInFolder: async (path: string) => {
      await window.ciphertextApi.showInFolder(path)
    },
  }
}
