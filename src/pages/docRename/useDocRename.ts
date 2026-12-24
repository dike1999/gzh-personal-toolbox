import { useBatchSlot } from '../../hooks/useBatchSlot'
import { mergeFiles, useFileDrop } from '../../hooks/useFileQueue'
import { useToolTask } from '../../hooks/useToolTask'
import { useRenameHistory, remapFiles, remapPath } from '../../hooks/useRenameHistory'
import { useEffect, useRef, useState } from 'react'
import type { DocRenameFileInfo, DocRenameResult, RenameItemResult } from '../../shared/types'
import {
  ProcessingCanceled,
  processSingleFile,
  type ProcessingStage,
} from './lib/processor'
import { terminateOcrWorker, releaseOcrWhenIdle } from './lib/pdf'

interface DocRenameOptions {
  qrTargetText: string
  useOcr: boolean
}

const OPTIONS_KEY = 'toolbox.docRenameOptions'
const DEFAULT_OPTIONS: DocRenameOptions = {
  qrTargetText: '没有符合条件',
  useOcr: true,
}

function loadOptions(): DocRenameOptions {
  try {
    const raw = localStorage.getItem(OPTIONS_KEY)
    if (!raw) return DEFAULT_OPTIONS
    const parsed = JSON.parse(raw) as Partial<DocRenameOptions>
    return {
      qrTargetText: parsed.qrTargetText || DEFAULT_OPTIONS.qrTargetText,
      useOcr: parsed.useOcr !== false,
    }
  } catch {
    return DEFAULT_OPTIONS
  }
}

function parentDir(filePath: string) {
  const index = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'))
  return filePath.slice(0, index === 0 || index === 2 && filePath[1] === ':' ? index + 1 : index)
}

export interface DocRenameModel {
  history: ReturnType<typeof useRenameHistory>
  renameFolders: boolean
  setRenameFolders: (value: boolean) => void
  clearFiles: () => void
  retry: () => Promise<void>
  failures: number
  pending: number
  cancelled: boolean
  files: DocRenameFileInfo[]
  folderPath: string
  rows: DocRenameResult[]
  logs: string[]
  running: boolean
  canceling: boolean
  stage: ProcessingStage | 'done'
  stageError: boolean
  progress: { done: number; total: number; current: string }
  options: DocRenameOptions
  lastReport: string
  reportError: string
  pickFiles: () => Promise<void>
  pickFolder: () => Promise<void>
  start: (checkQr: boolean) => Promise<void>
  stop: () => void
  exportReport: () => Promise<void>
  clearLogs: () => void
  setQrTargetText: (value: string) => void
  setUseOcr: (value: boolean) => void
  showInFolder: () => Promise<void>
}

export function useDocRename(): DocRenameModel {
  const [files, setFiles] = useState<DocRenameFileInfo[]>([])
  const [folderPath, setFolderPath] = useState('')
  const [rows, setRows] = useState<DocRenameResult[]>([])
  const [logs, setLogs] = useState<string[]>([])
  const { slot, controls } = useBatchSlot()
  const [running, setRunning] = useState(false)
  const [canceling, setCanceling] = useState(false)
  const [stage, setStage] = useState<ProcessingStage | 'done'>('read')
  const [stageError, setStageError] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0, current: '' })
  const [options, setOptions] = useState<DocRenameOptions>(loadOptions)
  const [lastReport, setLastReport] = useState('')
  const [reportError, setReportError] = useState('')
  const cancelRef = useRef(false)
  const [renameFolders, setRenameFolders] = useState(false)
  const [cancelled, setCancelled] = useState(false)
  const [failedPaths, setFailedPaths] = useState<string[]>([])
  const [lastQr, setLastQr] = useState(false)
  const [completed, setCompleted] = useState<string[]>([])
  const history = useRenameHistory('docRename', moves => {
    setFiles(prev => remapFiles(prev, moves))
    setFolderPath(prev => remapPath(prev, moves))
    setCompleted([])
    setFailedPaths([])
    setRows([])
    setLastReport('')
    setReportError('')
  })
  const completedPaths = new Set(completed)
  const pending = files.filter(file => !completedPaths.has(file.path))
  useFileDrop('doc-rename', running || history.undoing, incoming => {
    if (incoming.length) applySelection({ folderPath: parentDir(incoming[0].path), files: incoming }, '已追加拖入的文档')
  }, () => files.map((file) => file.path))
  async function retry() {
    await start(lastQr, files.filter(item => failedPaths.includes(item.path)))
  }
  useToolTask('doc-rename', {
    ...controls,
    running, done: progress.done, total: progress.total, detail: progress.current,
    phase: running ? 'processing' : undefined,
    cancel: stop, retry: failedPaths.length ? retry : undefined,
    outcome: cancelled ? 'cancelled' : stageError ? 'failed' :
      rows.some(row => !row.success) ? rows.some(row => row.success) ? 'partial' : 'failed' : 'success',
  })

  useEffect(() => {
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(options))
  }, [options])

  function log(message: string) {
    setLogs((prev) => [...prev, message])
  }

  function stop() {
    if (!running || cancelRef.current) return
    cancelRef.current = true
    slot.finish()
    setCanceling(true)
    log('已请求终止处理，正在中断当前任务…')
    void window.docRenameApi.abortFetch()
    void terminateOcrWorker()
  }

  async function pickFolder() {
    if (running) return
    const picked = await window.docRenameApi.pickFolder()
    if (picked.canceled) return
    applySelection(picked, `已选择文件夹: ${picked.folderPath}`)
  }

  async function pickFiles() {
    if (running) return
    const picked = await window.docRenameApi.pickFiles()
    if (picked.canceled) return
    applySelection(picked, `已选择 ${picked.files.length} 个文件`)
  }

  function applySelection(
    picked: { folderPath: string; files: DocRenameFileInfo[] },
    message: string,
  ) {
    if (!picked.files.length) {
      log('未找到可追加的文档')
      return
    }
    const next = mergeFiles(files, picked.files)
    setFolderPath(folderPath || picked.folderPath)
    setFiles(next)
    setCancelled(false)
    setLastReport('')
    setReportError('')
    log(message)
    log(`追加 ${next.length - files.length} 个文件，队列共 ${next.length} 个`)
  }

  async function runOne(
    file: DocRenameFileInfo,
    renamedNames: string[],
    checkQr: boolean,
    moves: RenameItemResult[],
  ): Promise<DocRenameResult> {
    return processSingleFile(file, {
      checkQr,
      qrTargetText: options.qrTargetText,
      useOcr: options.useOcr,
      initialFiles: files,
      renamedNames,
      log,
      shouldStop: () => cancelRef.current,
      onStage: setStage,
      onMove: move => { moves.push(move) },
    })
  }

  async function start(checkQr: boolean, queue = pending) {
    if (running || history.undoing || !history.ready || !folderPath || !queue.length) return
    if (renameFolders && !window.confirm('同时修改技术要求文书所在目录的名称？目录内未选中的文件路径也会改变。')) return
    const moves: RenameItemResult[] = []
    const previous = rows.filter(row => row.success)
    const results: DocRenameResult[] = []
    const renamed = new Map<string, string[]>()
    const retries: number[] = []
    const folders = new Set<string>()
    const failed = new Set<string>()
    const done = new Set(completed)
    cancelRef.current = false
    setLastQr(checkQr)
    setCancelled(false)
    setCanceling(false)
    setStage('read')
    setStageError(false)
    setRunning(true)
    setRows(previous)
    setLastReport('')
    setReportError('')
    setProgress({ done: 0, total: queue.length, current: '' })
    log(`开始处理 ${queue.length} 个文件${checkQr ? '（含二维码检查）' : ''}`)

    async function process(index: number, retrying = false) {
      const file = queue[index]
      const dir = parentDir(file.path)
      const names = renamed.get(dir) ?? []
      setProgress({ done: results.length, total: queue.length, current: file.name })
      const result = await runOne(file, names, checkQr, moves)
      results[index] = result
      setRows([...previous, ...results])
      const tech = result.docType === '技术要求变更对比表' || result.docType === '技术要求'
      if (result.success) {
        done.add(file.path)
        failed.delete(file.path)
        if (result.newFilename) renamed.set(dir, [...names, result.newFilename])
        if (tech && renameFolders) folders.add(dir)
      } else {
        failed.add(file.path)
        if (tech && !retrying && result.failureReason.includes('同文件夹中未找到可参考')) retries.push(index)
      }
    }

    try {
      await slot.enter()
      for (let index = 0; index < queue.length && !cancelRef.current; index++) {
        if (!await slot.checkpoint()) break
        await process(index)
      }
      for (const index of retries) {
        if (cancelRef.current || !await slot.checkpoint()) break
        await process(index, true)
      }
      // Restore order in the history depends on deepest-first folder moves.
      const sorted = [...folders].sort((a, b) => b.length - a.length)
      for (const dir of sorted) {
        if (cancelRef.current || !await slot.checkpoint()) break
        const changes = await window.docRenameApi.renameFolders([dir])
        for (const change of changes) {
          if (change.ok) moves.push(change)
          else setStageError(true)
          log(change.ok ? '文件夹重命名成功' : change.message || '文件夹重命名失败')
        }
      }
    } catch (error) {
      if (!(error instanceof ProcessingCanceled)) {
        setStageError(true)
        log(`处理异常终止: ${(error as Error).message}`)
      }
    } finally {
      const stopped = cancelRef.current
      setCancelled(stopped)
      setFiles(prev => remapFiles(prev, moves))
      setFolderPath(prev => remapPath(prev, moves))
      setCompleted([...done].map(path => remapPath(path, moves)))
      setFailedPaths([...failed].map(path => remapPath(path, moves)))
      const summary = `${stopped ? '已取消' : '处理结束'}，成功 ${results.length - failed.size}，失败 ${failed.size}`
      log(summary)
      setProgress({ done: results.length, total: queue.length, current: summary })
      releaseOcrWhenIdle()
      await history.record(moves)
      slot.finish()
      setRunning(false)
      setCanceling(false)
      if (!stopped) setStage('done')
    }
  }

  async function exportReport() {
    if (!folderPath) {
      setReportError('请先选择文件夹')
      return
    }
    if (!rows.length) {
      setReportError('当前没有可导出的处理报告，请先执行处理')
      return
    }
    const response = await window.docRenameApi.exportReport(folderPath, rows)
    if (!response.ok || !response.path) {
      setReportError(response.message ?? '报告导出失败')
      return
    }
    setReportError('')
    setLastReport(response.path)
    log(`报告文件已导出: ${response.path}`)
  }

  async function showInFolder() {
    const target = lastReport || folderPath
    if (target) await window.docRenameApi.showInFolder(target)
  }

  return {
    history, retry, cancelled, renameFolders, setRenameFolders,
    failures: failedPaths.length, pending: pending.length,
    clearFiles: () => {
      if (running || history.undoing) return
      setFiles([])
      setRows([])
      setCompleted([])
      setFailedPaths([])
      setFolderPath('')
      setLastReport('')
      setReportError('')
      setCancelled(false)
    },
    files,
    folderPath,
    rows,
    logs,
    running,
    canceling,
    stage,
    stageError,
    progress,
    options,
    lastReport,
    reportError,
    pickFiles,
    pickFolder,
    start,
    stop,
    exportReport,
    clearLogs: () => setLogs([]),
    setQrTargetText: (value) => setOptions((prev) => ({ ...prev, qrTargetText: value })),
    setUseOcr: (value) => setOptions((prev) => ({ ...prev, useOcr: value })),
    showInFolder,
  }
}
