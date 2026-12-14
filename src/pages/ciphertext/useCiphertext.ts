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
  templatePages: Record<string, number>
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
  const [templatePages, setTemplatePages] = useState<Record<string, number>>({})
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
              template: (() => {
                const templatePage = templatePages[file.path]
                const plan = plans[file.path]?.find((item) => item.page === templatePage)
                return plan ? { boxes: plan.boxes, keepBoxes: plan.keepBoxes } : undefined
              })(),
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
          },
          6,
        )
        next.push({ filePath: file.path, pages: result.previews })
        setPlans((current) => ({ ...current, [file.path]: result.plans }))
        setTemplatePages((current) => ({
          ...current,
          [file.path]: current[file.path] ?? result.plans[0]?.page ?? 0,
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
      setPreviews(next)
    } finally {
      setRunning(false)
      setProgress('')
    }
  }

  function toggleKeep(filePath: string, page: number) {
    const key = `${filePath}:${page}`
    setOverrides((current) => ({ ...current, [key]: !current[key] }))
  }

  function setTemplatePage(filePath: string, page: number) {
    setTemplatePages((current) => ({ ...current, [filePath]: page }))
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
    templatePages,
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
    preview,
    rework,
    cancel: () => {
      cancelRef.current = true
    },
    pickFiles,
    pickFolder,
    clear: () => {
      if (!running) setFiles([])
    },
    remove: (path: string) => {
      if (!running) setFiles((current) => current.filter((item) => item.path !== path))
    },
    run,
    showInFolder: async (path: string) => {
      await window.ciphertextApi.showInFolder(path)
    },
  }
}
