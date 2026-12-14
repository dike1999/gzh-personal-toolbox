import { useEffect, useRef, useState } from 'react'
import type { DocRenameFileInfo, DocRenameResult } from '../../shared/types'
import {
  ProcessingCanceled,
  processSingleFile,
  type ProcessingStage,
} from './lib/processor'
import { terminateOcrWorker } from './lib/pdf'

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

export interface DocRenameModel {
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
  const [running, setRunning] = useState(false)
  const [canceling, setCanceling] = useState(false)
  const [stage, setStage] = useState<ProcessingStage | 'done'>('read')
  const [stageError, setStageError] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0, current: '' })
  const [options, setOptions] = useState<DocRenameOptions>(loadOptions)
  const [lastReport, setLastReport] = useState('')
  const [reportError, setReportError] = useState('')
  const cancelRef = useRef(false)

  useEffect(() => {
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(options))
  }, [options])

  function log(message: string) {
    setLogs((prev) => [...prev, message])
  }

  function stop() {
    if (!running || cancelRef.current) return
    cancelRef.current = true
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
    setFolderPath(picked.folderPath)
    setFiles(picked.files)
    setRows([])
    setLastReport('')
    setReportError('')
    setLogs([])
    log(message)
    log(`共 ${picked.files.length} 个 PDF / Word 文件待处理`)
  }

  async function runOne(
    file: DocRenameFileInfo,
    renamedNames: string[],
    checkQr: boolean,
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
    })
  }

  async function start(checkQr: boolean) {
    if (running || !folderPath) return
    if (!files.length) {
      log('文件夹中没有可处理的 PDF / Word 文件')
      return
    }
    cancelRef.current = false
    setCanceling(false)
    setStage('read')
    setStageError(false)
    setRunning(true)
    setRows([])
    setLastReport('')
    setReportError('')
    setProgress({ done: 0, total: files.length, current: '' })
    log('')
    log(`开始处理 ${files.length} 个文件${checkQr ? '（含二维码检查）' : ''}`)

    const results: DocRenameResult[] = []
    const renamedNames: string[] = []
    const pendingRetry: Array<{ index: number; file: DocRenameFileInfo }> = []
    const techFolders = new Set<string>()
    let canceled = false

    let failed = false
    try {
      for (let index = 0; index < files.length; index += 1) {
        if (cancelRef.current) {
          canceled = true
          break
        }
        const file = files[index]
        setProgress({ done: index, total: files.length, current: file.name })
        log(`[${index + 1}/${files.length}] 开始处理`)
        log(`文件路径: ${file.path}`)
        let result: DocRenameResult
        try {
          result = await runOne(file, renamedNames, checkQr)
        } catch (error) {
          if (error instanceof ProcessingCanceled) {
            canceled = true
            break
          }
          throw error
        }
        results.push(result)
        setRows([...results])
        if (result.success && result.newFilename) renamedNames.push(result.newFilename)
        if (result.docType === '技术要求变更对比表' || result.docType === '技术要求') {
          techFolders.add(file.path.slice(0, Math.max(file.path.lastIndexOf('/'), file.path.lastIndexOf('\\'))))
        }
        if (
          !result.success &&
          (result.docType === '技术要求变更对比表' || result.docType === '技术要求') &&
          result.failureReason.includes('同文件夹中未找到可参考的已命名文件')
        ) {
          pendingRetry.push({ index: results.length - 1, file })
        }
      }

      for (let index = 0; index < pendingRetry.length; index += 1) {
        if (cancelRef.current) {
          canceled = true
          break
        }
        const { index: rowIndex, file } = pendingRetry[index]
        log('')
        log(`[重试 ${index + 1}/${pendingRetry.length}] ${file.path}`)
        try {
          const result = await runOne(file, renamedNames, checkQr)
          results[rowIndex] = result
          setRows([...results])
          if (result.success && result.newFilename) renamedNames.push(result.newFilename)
        } catch (error) {
          if (error instanceof ProcessingCanceled) {
            canceled = true
            break
          }
          throw error
        }
      }

      if (canceled) {
        log('')
        log(`处理已终止。已完成 ${results.length}/${files.length} 个文件`)
        log('已完成的处理结果仍可导出报告')
        setProgress({ done: results.length, total: files.length, current: '' })
        setStage('done')
        return
      }

      if (techFolders.size) {
        const renamedFolders = await window.docRenameApi.renameFolders(Array.from(techFolders))
        for (const folder of renamedFolders) {
          log(`文件夹重命名成功: ${folder.from} -> ${folder.to}`)
        }
        if (renamedFolders.length) {
          setFolderPath((current) => {
            let next = current
            for (const folder of renamedFolders) {
              if (next === folder.from || next.startsWith(`${folder.from}/`) || next.startsWith(`${folder.from}\\`)) {
                next = `${folder.to}${next.slice(folder.from.length)}`
              }
            }
            return next
          })
        }
      }

      const success = results.filter((item) => item.success).length
      const failed = results.length - success
      log('')
      log(`处理完成。成功: ${success}，失败: ${failed}`)
      log('如需导出处理报告，请点击“导出报告”按钮')
      setProgress({ done: results.length, total: files.length, current: '' })
      setStage('done')
    } catch (error) {
      failed = true
      setStageError(true)
      log(`处理异常终止: ${(error as Error).message}`)
      setProgress({ done: results.length, total: files.length, current: '' })
    } finally {
      setRunning(false)
      setCanceling(false)
      if (!failed) setStage('done')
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
