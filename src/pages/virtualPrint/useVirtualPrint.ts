import { useEffect, useState } from 'react'
import type {
  PdfBatchProgress,
  PdfBatchResult,
  PdfErrorCode,
  PdfFileInfo,
  PdfOutputMode,
} from '../../shared/types'
import type { RunRecord } from './types'

export interface Failure {
  code: PdfErrorCode
  message: string
}

export interface VirtualPrintModel {
  inputMode: 'files' | 'folder'
  files: PdfFileInfo[]
  folderPath: string
  outputMode: PdfOutputMode
  suffix: string
  outputDir: string
  openAfterSave: boolean
  pageCount: number | null
  hasSignature: boolean
  running: boolean
  batch: PdfBatchResult | null
  progress: PdfBatchProgress | null
  reportOpen: boolean
  history: RunRecord[]
  historyOpen: boolean
  settingsWidth: number
  draggingSplit: boolean
  failure: Failure | null
  notice: string
  previewFile: PdfFileInfo | null
  totalBytes: number
  outputHint: string
  closeReport: () => void
  toggleHistory: () => void
  closeHistory: () => void
  openHistoryRecord: (record: RunRecord) => void
  setInputMode: (mode: 'files' | 'folder') => void
  setSelectedPath: (path: string) => void
  setOutputMode: (mode: PdfOutputMode) => void
  setSuffix: (value: string) => void
  setOpenAfterSave: (value: boolean) => void
  handlePickFiles: () => Promise<void>
  handlePickFolder: () => Promise<void>
  handlePickOutputDir: () => Promise<void>
  handleRemoveFile: (path: string) => void
  handleClear: () => void
  handleStart: () => Promise<void>
  handleSplitterPointerDown: (event: React.PointerEvent<HTMLDivElement>) => void
  handleSplitterKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => void
  resetSplit: () => void
  stopDraggingSplit: () => void
}

export function useVirtualPrint(): VirtualPrintModel {
  const [inputMode, setInputMode] = useState<'files' | 'folder'>('files')
  const [files, setFiles] = useState<PdfFileInfo[]>([])
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [folderPath, setFolderPath] = useState('')
  const [outputMode, setOutputMode] = useState<PdfOutputMode>('suffix')
  const [suffix, setSuffix] = useState('-已处理')
  const [outputDir, setOutputDir] = useState('')
  const [openAfterSave, setOpenAfterSave] = useState(false)
  const [pageCount, setPageCount] = useState<number | null>(null)
  const [hasSignature, setHasSignature] = useState(false)
  const [running, setRunning] = useState(false)
  const [batch, setBatch] = useState<PdfBatchResult | null>(null)
  const [progress, setProgress] = useState<PdfBatchProgress | null>(null)
  const [reportOpen, setReportOpen] = useState(true)
  const [history, setHistory] = useState<RunRecord[]>([])
  const [historyOpen, setHistoryOpen] = useState(false)
  const [settingsWidth, setSettingsWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('toolbox.settingsWidth'))
    return Number.isFinite(saved) && saved >= 320 ? saved : 440
  })
  const [draggingSplit, setDraggingSplit] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [notice, setNotice] = useState('')

  const previewFile =
    files.find((file) => file.path === selectedPath) ?? files[0] ?? null
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0)

  useEffect(() => {
    localStorage.setItem('toolbox.settingsWidth', String(settingsWidth))
  }, [settingsWidth])

  useEffect(() => {
    return window.pdfApi.onBatchProgress((next) => setProgress(next))
  }, [])

  function clampSettingsWidth(next: number): number {
    const body = document.querySelector('.workspace-body')
    const max = body ? Math.max(340, body.getBoundingClientRect().width - 280) : 680
    return Math.round(Math.min(Math.max(next, 340), max))
  }

  useEffect(() => {
    function handleResize() {
      if (window.innerWidth <= 860) return
      if (!document.querySelector('.workspace-body')) return
      setSettingsWidth((prev) => clampSettingsWidth(prev))
    }
    handleResize()
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  useEffect(() => {
    setBatch(null)
    setFailure(null)
    setNotice('')
    setPageCount(null)
    setHasSignature(false)

    if (!previewFile) return

    let canceled = false
    window.pdfApi
      .inspect(previewFile.path)
      .then((inspected) => {
        if (canceled) return
        if (inspected.ok) {
          setPageCount(inspected.result.pageCount)
          setHasSignature(inspected.result.hasSignature)
        }
      })
      .catch(() => undefined)

    return () => {
      canceled = true
    }
  }, [previewFile])

  function handleSplitterPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    const splitter = event.currentTarget
    const body = splitter.parentElement
    if (!body) return
    const rect = body.getBoundingClientRect()
    const startX = event.clientX
    const startWidth = settingsWidth
    splitter.setPointerCapture(event.pointerId)
    setDraggingSplit(true)

    function handleMove(moveEvent: PointerEvent) {
      const delta = startX - moveEvent.clientX
      const max = Math.max(340, rect.width - 280)
      setSettingsWidth(Math.round(Math.min(Math.max(startWidth + delta, 340), max)))
    }

    function finish() {
      setDraggingSplit(false)
      splitter.removeEventListener('pointermove', handleMove)
      splitter.removeEventListener('pointerup', finish)
      splitter.removeEventListener('pointercancel', finish)
      if (splitter.hasPointerCapture(event.pointerId)) {
        splitter.releasePointerCapture(event.pointerId)
      }
    }

    splitter.addEventListener('pointermove', handleMove)
    splitter.addEventListener('pointerup', finish)
    splitter.addEventListener('pointercancel', finish)
  }

  function handleSplitterKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    setSettingsWidth((prev) =>
      clampSettingsWidth(prev + (event.key === 'ArrowLeft' ? 24 : -24)),
    )
  }

  async function handlePickFiles() {
    const picked = await window.pdfApi.pickFiles()
    if (picked.length === 0) return
    setInputMode('files')
    setFolderPath('')
    setFiles(picked)
    setSelectedPath(picked[0]?.path ?? null)
  }

  async function handlePickFolder() {
    const picked = await window.pdfApi.pickFolder()
    if (picked.canceled) return
    setInputMode('folder')
    setFolderPath(picked.folderPath)
    setFiles(picked.files)
    setSelectedPath(picked.files[0]?.path ?? null)
    if (picked.files.length === 0) {
      setNotice('该文件夹及其子文件夹中没有找到 PDF 文件。')
    }
  }

  async function handlePickOutputDir() {
    const picked = await window.pdfApi.pickOutputDir()
    if (!picked) return
    setOutputDir(picked)
  }

  function handleRemoveFile(filePath: string) {
    setFiles((prev) => {
      const next = prev.filter((file) => file.path !== filePath)
      if (filePath === selectedPath) {
        setSelectedPath(next[0]?.path ?? null)
      }
      return next
    })
  }

  function handleClear() {
    setFiles([])
    setSelectedPath(null)
    setOutputDir('')
    setFolderPath('')
    setBatch(null)
    setFailure(null)
    setNotice('')
  }

  async function handleStart() {
    if (files.length === 0 || running) return
    if (outputMode === 'suffix' && !suffix.trim()) {
      setFailure({ code: 'invalid', message: '请填写后缀，例如 -已处理' })
      return
    }

    setRunning(true)
    setProgress({ done: 0, total: files.length, currentName: '' })
    setBatch(null)
    setFailure(null)
    setNotice('')
    try {
      const response = await window.pdfApi.runBatch(
        files.map((file) => file.path),
        { outputMode, suffix, outputDir },
      )
      if (response.ok) {
        setBatch(response.result)
        setReportOpen(true)
        setHistoryOpen(false)
        setHistory((prev) => [
          {
            id: `${Date.now()}`,
            at: Date.now(),
            batch: response.result,
            outputMode,
            suffix,
            outputDir,
          },
          ...prev,
        ])
        if (openAfterSave && response.result.items.length === 1) {
          const outputPath = response.result.items[0].outputPath
          if (outputPath) await window.pdfApi.openPath(outputPath)
        }
      } else {
        setFailure({ code: response.code, message: response.message })
      }
    } catch (error) {
      setFailure({ code: 'unknown', message: (error as Error).message })
    } finally {
      setRunning(false)
      setProgress(null)
    }
  }

  const outputHint =
    outputMode === 'overwrite'
      ? '处理结果直接覆盖原文件，源文件不可恢复，请提前备份。'
      : `原文件保持不变，新文件命名为「原名${suffix.trim() || '-xxx'}.pdf」${
          outputDir ? `，输出到 ${outputDir}` : '，输出到各自原目录'
        }。`

  return {
    inputMode,
    files,
    folderPath,
    outputMode,
    suffix,
    outputDir,
    openAfterSave,
    pageCount,
    hasSignature,
    running,
    batch,
    progress,
    reportOpen,
    history,
    historyOpen,
    settingsWidth,
    draggingSplit,
    failure,
    notice,
    previewFile,
    totalBytes,
    outputHint,
    closeReport: () => setReportOpen(false),
    toggleHistory: () => setHistoryOpen((prev) => !prev),
    closeHistory: () => setHistoryOpen(false),
    openHistoryRecord: (record: RunRecord) => {
      setBatch(record.batch)
      setReportOpen(true)
      setHistoryOpen(false)
    },
    setInputMode,
    setSelectedPath,
    setOutputMode,
    setSuffix,
    setOpenAfterSave,
    handlePickFiles,
    handlePickFolder,
    handlePickOutputDir,
    handleRemoveFile,
    handleClear,
    handleStart,
    handleSplitterPointerDown,
    handleSplitterKeyDown,
    resetSplit: () => setSettingsWidth(clampSettingsWidth(440)),
    stopDraggingSplit: () => setDraggingSplit(false),
  }
}
