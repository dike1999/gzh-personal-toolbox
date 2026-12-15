import { useRef, useState } from 'react'
import type { CiphertextPageResult, CiphertextPreview } from '../../shared/types'
import { previewPdf, processPdf } from './lib/processor'

export interface CiphertextFileItem {
  path: string
  name: string
  status: 'pending' | 'running' | 'done' | 'error'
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
  previews: CiphertextPreview[]
  setStandardColumn: (value: boolean) => void
  setResultNumbers: (value: boolean) => void
  setOcr: (value: boolean) => void
  setRatio: (value: number) => void
  setOutputSuffix: (value: string) => void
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

function fileName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() ?? filePath
}

export function useCiphertext(): CiphertextModel {
  const [files, setFiles] = useState<CiphertextFileItem[]>([])
  const [standardColumn, setStandardColumn] = useState(true)
  const [resultNumbers, setResultNumbers] = useState(true)
  const [ocr, setOcr] = useState(true)
  const [ratio, setRatio] = useState(0.6)
  const [outputSuffix, setOutputSuffix] = useState('-遮盖版')
  const [startPage, setStartPage] = useState(0)
  const [endPage, setEndPage] = useState(0)
  const [overrides, setOverrides] = useState<Record<string, boolean>>({})
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState('')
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
  const cancelRef = useRef(false)

  const pageRange =
    startPage > 0 || endPage > 0
      ? { start: startPage || 1, end: endPage || Number.MAX_SAFE_INTEGER }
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

  function rangeOverridesFor(
    filePath: string,
    options?: { manual?: { page: number; x0: number; x1: number }; templatePage?: number },
  ): Record<number, { x0: number; x1: number }> {
    const overrides: Record<number, { x0: number; x1: number }> = {}
    const manual = { ...manualRanges }
    if (options?.manual) {
      manual[`${filePath}:${options.manual.page}`] = {
        x0: options.manual.x0,
        x1: options.manual.x1,
      }
    }
    const templatePage = options?.templatePage ?? templatePages[filePath]
    const plan = plans[filePath]?.find((item) => item.page === templatePage)
    const templateBox = plan?.boxes[0]
    for (const page of plans[filePath] ?? []) {
      const range = manual[`${filePath}:${page.page}`]
      if (range) {
        overrides[page.page] = range
      } else if (templatePage && page.page >= templatePage && templateBox) {
        overrides[page.page] = { x0: templateBox.x0, x1: templateBox.x1 }
      }
    }
    return overrides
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
      const existing = new Set(current.map((item) => item.path))
      const added = paths
        .filter((filePath) => !existing.has(filePath))
        .map((filePath) => ({
          path: filePath,
          name: fileName(filePath),
          status: 'pending' as const,
          pages: [],
          outputPath: '',
          error: '',
        }))
      return [...current, ...added]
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

  async function run() {
    if (running || !files.length) return
    setRunning(true)
    cancelRef.current = false
    setProgress('')
    try {
      for (const file of files) {
        if (file.status === 'done') continue
        updateItem(file.path, { status: 'running', error: '', pages: [] })
        try {
          const data = await window.ciphertextApi.readFile(file.path)
          setProgress(`正在识别：${file.name}`)
          const processed = await processPdf(
            data,
            {
              standardColumn,
              resultNumbers,
              ocr,
              ratio,
              pageRange,
              keepPages: keepPagesFor(file.path),
              rangeOverrides: rangeOverridesFor(file.path),
              rectOverrides: rectOverridesFor(file.path),
            },
            (page, total) =>
              setProgress(`正在处理：${file.name}（${page}/${total} 页）`),
            () => cancelRef.current,
          )
          let outputPath = ''
          if (processed.updates.length) {
            setProgress(`正在写出：${file.name}`)
            outputPath = (
              await window.ciphertextApi.assemble(
                file.path,
                processed.updates,
                outputSuffix,
              )
            ).outputPath
          }
          updateItem(file.path, {
            status: 'done',
            pages: processed.pages,
            outputPath,
          })
        } catch (error) {
          updateItem(file.path, {
            status: 'error',
            error: (error as Error).message,
          })
        }
      }
      setProgress('')
    } finally {
      setRunning(false)
    }
  }

  async function preview() {
    if (running || !files.length) return
    setRunning(true)
    cancelRef.current = false
    setProgress('正在生成遮盖预览…')
    const next: CiphertextPreview[] = []
    try {
      for (const file of files) {
        if (cancelRef.current) break
        const data = await window.ciphertextApi.readFile(file.path)
        const result = await previewPdf(
          data,
          {
            standardColumn,
            resultNumbers,
            ocr,
            ratio,
            pageRange,
            keepPages: keepPagesFor(file.path),
            skipPages: skippedPagesFor(file.path),
            forceStandardPages: forcedStandardPagesFor(file.path),
          },
          4,
        )
        next.push({ filePath: file.path, pages: result.previews })
        setPlans((current) => ({ ...current, [file.path]: result.plans }))
        const firstBox = result.plans[0]?.boxes[0]
        if (firstBox) {
          setColumnWidths((current) => ({
            ...current,
            [file.path]: { x0: firstBox.x0, x1: firstBox.x1 },
          }))
        }
        setStampPages((current) => ({
          ...current,
          [file.path]: result.stampPage ?? 0,
        }))
        setTotalPages((current) => ({
          ...current,
          [file.path]: result.totalPages,
        }))
        setPageCursors((current) => ({
          ...current,
          [file.path]: current[file.path] ?? result.previews[0]?.page ?? 1,
        }))
        setAnalyses((current) => ({
          ...current,
          [file.path]: {
            kind: result.scanned ? 'ocr' : 'text',
            standard: result.pages.some((item) => item.standardColumn),
          },
        }))
        if (result.previews.length && startPage === 0) {
          setStartPage(result.previews[0].page)
        }
      }
      if (!cancelRef.current) setPreviews(next)
    } finally {
      setRunning(false)
      setProgress('')
    }
  }

  function toggleKeep(filePath: string, page: number) {
    const key = `${filePath}:${page}`
    setOverrides((current) => ({ ...current, [key]: !current[key] }))
  }

  async function refreshFile(
    filePath: string,
    options?: {
      manual?: { page: number; x0: number; x1: number }
      templatePage?: number
      skipPages?: number[]
      rectOverride?: { page: number; rects: Array<{ x0: number; y0: number; x1: number; y1: number }> }
    },
  ) {
    if (!plans[filePath]?.length) return
    const data = await window.ciphertextApi.readFile(filePath)
    const result = await previewPdf(
      data,
      {
        standardColumn,
        resultNumbers,
        ocr,
        ratio,
        pageRange,
        keepPages: keepPagesFor(filePath),
        skipPages: options?.skipPages ?? skippedPagesFor(filePath),
        rangeOverrides: rangeOverridesFor(filePath, options),
        rectOverrides: {
          ...rectOverridesFor(filePath),
          ...(options?.rectOverride
            ? { [options.rectOverride.page]: options.rectOverride.rects }
            : {}),
        },
      },
      4,
    )
    setPreviews((current) =>
      current.map((item) =>
        item.filePath === filePath
          ? { ...item, pages: result.previews }
          : item,
      ),
    )
    setPlans((current) => ({ ...current, [filePath]: result.plans }))
  }

  function setTemplatePage(filePath: string, page: number) {
    setTemplatePages((current) => ({ ...current, [filePath]: page }))
    void refreshFile(filePath, { templatePage: page || 0 })
  }

  function setManualRange(filePath: string, page: number, x0: number, x1: number) {
    setManualRanges((current) => ({
      ...current,
      [`${filePath}:${page}`]: { x0: Math.min(x0, x1), x1: Math.max(x0, x1) },
    }))
    void refreshFile(filePath, {
      manual: { page, x0: Math.min(x0, x1), x1: Math.max(x0, x1) },
    })
  }

  function addRect(
    filePath: string,
    page: number,
    rect: { x0: number; y0: number; x1: number; y1: number },
  ) {
    const key = `${filePath}:${page}`
    const previous = manualRects[key] ?? []
    const next = [...previous, rect]
    setManualRects((current) => ({
      ...current,
      [key]: next,
    }))
    setSkipPages((current) => ({ ...current, [key]: false }))
    if (!previous.length) {
      void viewPage(filePath, page, { rects: next })
    }
  }

  function clearRects(filePath: string, page: number) {
    const key = `${filePath}:${page}`
    setManualRects((current) => ({ ...current, [key]: [] }))
  }

  function clearPage(filePath: string, page: number) {
    const key = `${filePath}:${page}`
    setManualRects((current) => ({ ...current, [key]: [] }))
    setSkipPages((current) => ({ ...current, [key]: true }))
    void viewPage(filePath, page, { skip: true, rects: [] })
  }

  function toggleSkipPage(filePath: string, page: number) {
    const key = `${filePath}:${page}`
    const next = !skipPages[key]
    setSkipPages((current) => ({ ...current, [key]: next }))
    const list = new Set(skippedPagesFor(filePath))
    if (next) list.add(page)
    else list.delete(page)
    void refreshFile(filePath, { skipPages: Array.from(list) })
  }

  function setRectTemplatePage(filePath: string, page: number) {
    setRectTemplates((current) => ({ ...current, [filePath]: page }))
  }

  function toggleManualMode(filePath: string) {
    setManualModes((current) => ({ ...current, [filePath]: !current[filePath] }))
    setTimeout(() => void preview(), 0)
  }

  function toggleForceStandard(filePath: string) {
    setForceStandardModes((current) => ({
      ...current,
      [filePath]: !current[filePath],
    }))
    setTimeout(() => void preview(), 0)
  }

  async function viewPage(
    filePath: string,
    page: number,
    options?: { skip?: boolean; rects?: Array<{ x0: number; y0: number; x1: number; y1: number }> },
  ) {
    const total = totalPages[filePath] ?? 0
    if (page < 1 || (total && page > total)) return
    setPageCursors((current) => ({ ...current, [filePath]: page }))
    const data = await window.ciphertextApi.readFile(filePath)
    const result = await previewPdf(
      data,
      {
        standardColumn,
        resultNumbers,
        ocr,
        ratio,
        pageRange: { start: page, end: page },
        keepPages: keepPagesFor(filePath),
        skipPages: options?.skip
          ? Array.from(new Set([...skippedPagesFor(filePath), page]))
          : skippedPagesFor(filePath),
        forceStandardPages: forcedStandardPagesFor(filePath),
        rangeOverrides: rangeOverridesFor(filePath),
        rectOverrides: options?.rects
          ? { [page]: options.rects }
          : rectOverridesFor(filePath),
      },
      1,
    )
    const preview = result.previews[0]
    if (!preview) return
    setPreviews((current) =>
      current.map((item) => {
        if (item.filePath !== filePath) return item
        const pages = item.pages.filter((entry) => entry.page !== page)
        return {
          ...item,
          pages: [...pages, preview].sort((a, b) => a.page - b.page),
        }
      }),
    )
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
    progress,
    previews,
    setStandardColumn,
    setResultNumbers,
    setOcr,
    setRatio,
    setOutputSuffix,
    setStartPage,
    setEndPage,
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
    viewPage,
    preview,
    rework,
    cancel: () => {
      cancelRef.current = true
    },
    pickFiles,
    pickFolder,
    clear: () => {
      if (running) {
        cancelRef.current = true
        setRunning(false)
        setProgress('')
      }
      setFiles([])
      setPreviews([])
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
      setFiles((current) => current.filter((item) => item.path !== path))
      setPreviews((current) => current.filter((item) => item.filePath !== path))
      setPlans((current) => {
        const next = { ...current }
        delete next[path]
        return next
      })
      setAnalyses((current) => {
        const next = { ...current }
        delete next[path]
        return next
      })
      setStampPages((current) => {
        const next = { ...current }
        delete next[path]
        return next
      })
      setTotalPages((current) => {
        const next = { ...current }
        delete next[path]
        return next
      })
      setPageCursors((current) => {
        const next = { ...current }
        delete next[path]
        return next
      })
    },
    run,
    showInFolder: async (path: string) => {
      await window.ciphertextApi.showInFolder(path)
    },
  }
}
