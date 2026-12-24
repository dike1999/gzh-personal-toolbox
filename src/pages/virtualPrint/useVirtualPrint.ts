import { usePdfHistory, usePdfJob, useSelection } from '../../hooks/usePdfJob'
import { useFileDrop, mergeFiles } from '../../hooks/useFileQueue'
import { usePreference } from '../../hooks/usePreference'
import { useUndoRedo } from '../../hooks/useUndoRedo'
import { sanitizeSuffix } from '../../shared/pdfOutput'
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

export interface PrintPreset {
  outputMode: PdfOutputMode
  suffix: string
  outputDir: string
  openAfterSave: boolean
}

export interface VirtualPrintModel {
  inputMode: 'files' | 'folder'
  files: PdfFileInfo[]
  folderPath: string
  outputMode: PdfOutputMode
  suffix: string
  outputSuffix: string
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
  applyPreset: (value: PrintPreset) => void
  handlePickFiles: () => Promise<void>
  handlePickFolder: () => Promise<void>
  handlePickOutputDir: () => Promise<void>
  resetOutputDir: () => void
  removeFiles: (paths: string[]) => void
  job: ReturnType<typeof usePdfJob>
  targetCount: number
  resume: () => Promise<void>
  cancel: () => void
  retry: () => void
  clearHistory: () => void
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
  const [outputMode, setOutputModeState] = useState<PdfOutputMode>('suffix')
  const [suffix, setSuffixState] = usePreference('virtualPrint.suffix', '-已处理')
  const outputSuffix = sanitizeSuffix(suffix)
  const [outputDir, setOutputDirState] = useState('')
  const [openAfterSave, setOpenAfterSaveState] = usePreference('virtualPrint.openAfter', false)
  const [pageCount, setPageCount] = useState<number | null>(null)
  const [hasSignature, setHasSignature] = useState(false)
  const [running, setRunning] = useState(false)
  const [batch, setBatch] = useState<PdfBatchResult | null>(null)
  const [progress, setProgress] = useState<PdfBatchProgress | null>(null)
  const [reportOpen, setReportOpen] = useState(true)
  const [history, setHistory] = usePdfHistory<RunRecord>('print')
  const [historyOpen, setHistoryOpen] = useState(false)
  const [settingsWidth, setSettingsWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('toolbox.settingsWidth'))
    return Number.isFinite(saved) && saved >= 310 ? saved : 360
  })
  const [draggingSplit, setDraggingSplit] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [notice, setNotice] = useState('')
  const undo = useUndoRedo('virtual-print')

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
    const body = document.querySelector('.vp-workspace .workspace-body')
    const width = body?.getBoundingClientRect().width
    const max = width ? Math.max(310, Math.floor(width * 0.56)) : 680
    return Math.round(Math.min(Math.max(next, 310), max))
  }

  useEffect(() => {
    setFailure(null)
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
    const startWidth = rect.right - splitter.getBoundingClientRect().left - 6
    splitter.setPointerCapture(event.pointerId)
    setDraggingSplit(true)

    function handleMove(moveEvent: PointerEvent) {
      const delta = startX - moveEvent.clientX
      setSettingsWidth(clampSettingsWidth(startWidth + delta))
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
    setNotice('')
    setInputMode('files')
    setFolderPath('')
    append(picked)
  }

  async function handlePickFolder() {
    const picked = await window.pdfApi.pickFolder()
    if (picked.canceled) return
    setNotice('')
    setInputMode('folder')
    setFolderPath(picked.folderPath)
    append(picked.files)
    if (picked.files.length === 0) {
      setNotice('该文件夹及其子文件夹中没有找到 PDF 文件。')
    }
  }

  async function handlePickOutputDir() {
    const picked = await window.pdfApi.pickOutputDir()
    if (!picked) return
    setOutputDirState(picked)
  }

  function append(incoming: PdfFileInfo[]) {
    if (running || !incoming.length) return
    setFiles(prev => mergeFiles(prev, incoming))
    setSelectedPath(prev => prev ?? incoming[0].path)
    setNotice('')
    setReportOpen(false)
  }
  useFileDrop('virtual-print', running, append, () => files.map((file) => file.path))

  function setOutputMode(value: PdfOutputMode) {
    if (value === outputMode) return
    const previous = outputMode
    setOutputModeState(value)
    undo.push({ label: '保存方式', undo: () => setOutputModeState(previous), redo: () => setOutputModeState(value) })
  }

  function setSuffix(value: string) {
    if (value === suffix) return
    const previous = suffix
    setSuffixState(value)
    undo.push({ label: '文件名后缀', undo: () => setSuffixState(previous), redo: () => setSuffixState(value) })
  }

  function setOpenAfterSave(value: boolean) {
    if (value === openAfterSave) return
    const previous = openAfterSave
    setOpenAfterSaveState(value)
    undo.push({ label: '完成后打开 PDF', undo: () => setOpenAfterSaveState(previous), redo: () => setOpenAfterSaveState(value) })
  }

  function applyPreset(value: PrintPreset) {
    const previous: PrintPreset = { outputMode, suffix, outputDir, openAfterSave }
    setOutputModeState(value.outputMode)
    setSuffixState(value.suffix)
    setOutputDirState(value.outputDir)
    setOpenAfterSaveState(value.openAfterSave)
    undo.push({
      label: '应用打印预设',
      undo: () => {
        setOutputModeState(previous.outputMode)
        setSuffixState(previous.suffix)
        setOutputDirState(previous.outputDir)
        setOpenAfterSaveState(previous.openAfterSave)
      },
      redo: () => {
        setOutputModeState(value.outputMode)
        setSuffixState(value.suffix)
        setOutputDirState(value.outputDir)
        setOpenAfterSaveState(value.openAfterSave)
      },
    })
  }

  function removeFiles(paths: string[]) {
    const removed = new Set(paths)
    const previousFiles = files
    const previousSelected = selectedPath
    const next = files.filter(file => !removed.has(file.path))
    if (!next.length) return handleClear()
    setFiles(next)
    if (selectedPath && removed.has(selectedPath)) setSelectedPath(next[0].path)
    undo.push({
      label: `移除 ${paths.length} 个文件`,
      undo: () => { setFiles(previousFiles); setSelectedPath(previousSelected) },
      redo: () => { setFiles(next); setSelectedPath(next.some(file => file.path === selectedPath) ? selectedPath : next[0]?.path ?? null) },
    })
  }

  function handleClear() {
    const previousFiles = files
    const previousSelected = selectedPath
    if (previousFiles.length) {
      undo.push({
        label: '清空文件队列',
        undo: () => { setFiles(previousFiles); setSelectedPath(previousSelected) },
        redo: () => { setFiles([]); setSelectedPath(null) },
      })
    }
    setFiles([])
    setSelectedPath(null)
    setOutputDirState('')
    setFolderPath('')
    setBatch(null)
    setFailure(null)
    setNotice('')
  }

  function retry() {
    const failed = new Set(batch?.items.filter(i => !i.ok && !i.cancelled).map(i => i.inputPath))
    const targets = files.filter(file => failed.has(file.path))
    if (targets.length) void run(targets)
    else setNotice('失败项已不在当前队列中')
  }
  const job = usePdfJob('print', running, progress, batch, retry)

  const targets = useSelection(files, job)
  async function run(targets: PdfFileInfo[], resume = false) {
    if (running || (!resume && !targets.length)) return
    if (!resume && outputMode === 'suffix' && !outputSuffix) {
      setFailure({ code: 'invalid', message: '请填写后缀，例如 -已处理' })
      return
    }

    const recovery = job.recovery
    setRunning(true)
    setProgress({ done: 0, total: targets.length, currentName: '', phase: 'inspect' })
    setBatch(null)
    setFailure(null)
    setNotice('')
    try {
      if (!await job.slot.enter()) return
      const response = resume ? await window.pdfApi.resume('print') : await window.pdfApi.runBatch(
        targets.map((file) => file.path),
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
            outputMode: resume && recovery ? recovery.outputMode : outputMode,
            suffix: resume && recovery ? recovery.suffix : outputSuffix,
            outputDir: resume && recovery ? recovery.outputDir : outputDir,
          },
          ...prev.slice(0, 19),
        ])
        if (!resume && openAfterSave && files.length === 1 && response.result.items.length === 1) {
          const outputPath = response.result.items[0].outputPath
          if (outputPath) await window.pdfApi.openPath(outputPath)
        }
      } else {
        setFailure({ code: response.code, message: response.message })
      }
    } catch (error) {
      setFailure({ code: 'unknown', message: (error as Error).message })
    } finally {
      job.slot.finish()
      setRunning(false)
      setProgress(null)
    }
  }

  const outputHint =
    outputMode === 'overwrite'
      ? '处理结果直接覆盖原文件，源文件不可恢复，请提前备份。'
      : `原文件保持不变，新文件命名为「原名${outputSuffix || '-xxx'}.pdf」${
          outputDir ? `，输出到 ${outputDir}` : '，输出到各自原目录'
        }。`

  return {
    inputMode,
    files,
    folderPath,
    outputMode,
    suffix,
    outputSuffix,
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
    applyPreset,
    handlePickFiles,
    handlePickFolder,
    handlePickOutputDir,
    resetOutputDir: () => setOutputDirState(''),
    removeFiles,
    job, cancel: job.cancel, targetCount: targets.length,
    resume: () => run([], true),
    retry,
    clearHistory: () => setHistory([]),
    handleClear,
    handleStart: () => run(targets),
    handleSplitterPointerDown,
    handleSplitterKeyDown,
    resetSplit: () => setSettingsWidth(clampSettingsWidth(360)),
    stopDraggingSplit: () => setDraggingSplit(false),
  }
}
