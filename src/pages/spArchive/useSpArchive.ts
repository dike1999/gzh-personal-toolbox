import { useEffect, useState } from 'react'
import type {
  SpArchivePreview,
  SpArchiveRunResult,
  ToolConfigResult,
} from '../../shared/types'

export interface SpArchiveModel {
  excelPath: string
  archiveBase: string
  companyFolder: string
  writeBack: boolean
  configPath: string
  config: ToolConfigResult | null
  enableArchive: boolean
  enableUpload: boolean
  preview: SpArchivePreview | null
  result: SpArchiveRunResult | null
  running: boolean
  loading: boolean
  error: string
  logs: string[]
  stage: string
  stageError: boolean
  pickConfig: () => Promise<void>
  autoFindSummary: () => Promise<void>
  pickExcel: () => Promise<void>
  pickArchiveBase: () => Promise<void>
  setCompanyFolder: (value: string) => void
  setWriteBack: (value: boolean) => void
  setEnableArchive: (value: boolean) => void
  setEnableUpload: (value: boolean) => void
  run: () => Promise<void>
  showOutput: () => Promise<void>
}

export function useSpArchive(): SpArchiveModel {
  const [excelPath, setExcelPath] = useState('')
  const [archiveBase, setArchiveBase] = useState('')
  const [companyFolder, setCompanyFolder] = useState('')
  const [writeBack, setWriteBack] = useState(false)
  const [configPath, setConfigPath] = useState('')
  const [config, setConfig] = useState<ToolConfigResult | null>(null)
  const [enableArchive, setEnableArchive] = useState(true)
  const [enableUpload, setEnableUpload] = useState(true)
  const [preview, setPreview] = useState<SpArchivePreview | null>(null)
  const [result, setResult] = useState<SpArchiveRunResult | null>(null)
  const [running, setRunning] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [logs, setLogs] = useState<string[]>([])
  const [stage, setStage] = useState('')
  const [stageError, setStageError] = useState(false)

  useEffect(() => window.spArchiveApi.onLog((line) => setLogs((prev) => [...prev, line])), [])
  useEffect(() => window.spArchiveApi.onStage((next) => setStage(next)), [])
  useEffect(() => {
    window.spArchiveApi
      .loadConfig('')
      .then(applyConfig)
      .catch(() =>
        setError('尚未导入用户配置，请先在左侧「应用配置」导入 config.json'),
      )
  }, [])

  async function applyConfig(next: ToolConfigResult) {
    setConfig(next)
    setConfigPath(next.configPath)
    setArchiveBase(next.profile.archiveBasePrefix)
    setCompanyFolder(next.profile.archiveCompanyFolder)
    const summary = await window.spArchiveApi.findTodaySummary(next.profile.todayFileFolder)
    if (!summary.canceled) {
      setExcelPath(summary.path)
      setLoading(true)
      try {
        setPreview(await window.spArchiveApi.preview(summary.path))
      } catch (loadError) {
        setError((loadError as Error).message)
      } finally {
        setLoading(false)
      }
    }
  }

  async function pickConfig() {
    const picked = await window.spArchiveApi.pickConfig()
    if (picked.canceled) return
    try {
      await applyConfig(await window.spArchiveApi.loadConfig(picked.path))
    } catch (loadError) {
      setError((loadError as Error).message)
    }
  }

  async function autoFindSummary() {
    if (!config?.profile.todayFileFolder) return
    const found = await window.spArchiveApi.findTodaySummary(config.profile.todayFileFolder)
    if (found.canceled) {
      setError('今天目录下没有找到当天汇总 Excel')
      return
    }
    setExcelPath(found.path)
    setPreview(await window.spArchiveApi.preview(found.path))
  }

  async function pickExcel() {
    const picked = await window.spArchiveApi.pickExcel()
    if (picked.canceled) return
    setExcelPath(picked.path)
    setResult(null)
    setError('')
    setLoading(true)
    try {
      setPreview(await window.spArchiveApi.preview(picked.path))
    } catch (loadError) {
      setPreview(null)
      setError((loadError as Error).message)
    } finally {
      setLoading(false)
    }
  }

  async function pickArchiveBase() {
    const picked = await window.spArchiveApi.pickFolder()
    if (!picked.canceled) setArchiveBase(picked.path)
  }

  async function run() {
    if (running || !excelPath || !archiveBase || !configPath) return
    setRunning(true)
    setStage('read')
    setStageError(false)
    setError('')
    setLogs([])
    try {
      setResult(
        await window.spArchiveApi.run({
          excelPath,
          archiveBase,
          companyFolder,
          writeBack,
          configPath,
          enableArchive,
          enableUpload,
        }),
      )
    } catch (runError) {
      setStageError(true)
      setError((runError as Error).message)
    } finally {
      setRunning(false)
    }
  }

  async function showOutput() {
    if (result?.outputExcelPath) {
      await window.spArchiveApi.showInFolder(result.outputExcelPath)
    }
  }

  return {
    excelPath,
    archiveBase,
    companyFolder,
    writeBack,
    configPath,
    config,
    enableArchive,
    enableUpload,
    preview,
    result,
    running,
    loading,
    error,
    logs,
    stage,
    stageError,
    pickConfig,
    autoFindSummary,
    pickExcel,
    pickArchiveBase,
    setCompanyFolder,
    setWriteBack,
    setEnableArchive,
    setEnableUpload,
    run,
    showOutput,
  }
}
