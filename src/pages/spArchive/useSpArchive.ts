import { useToolTask } from '../../hooks/useToolTask'
import { useBatchSlot } from '../../hooks/useBatchSlot'
import { usePreference } from '../../hooks/usePreference'
import { useCallback, useEffect, useRef, useState } from 'react'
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
  cancel: () => void
  canceling: boolean
  retry: (() => void) | undefined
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
  const [enableArchive, setEnableArchive] = usePreference('sp.archive', true)
  const [enableUpload, setEnableUpload] = useState(false)
  const [preview, setPreview] = useState<SpArchivePreview | null>(null)
  const [result, setResult] = useState<SpArchiveRunResult | null>(null)
  const [running, setRunning] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [logs, setLogs] = useState<string[]>([])
  const [stage, setStage] = useState('')
  const [canceling, setCanceling] = useState(false)
  const [lastInput, setLastInput] = useState('')
  const fingerprint = JSON.stringify([excelPath, archiveBase, companyFolder, writeBack, enableArchive, enableUpload])
  const [stageError, setStageError] = useState(false)
  const { slot, controls } = useBatchSlot()

  useEffect(() => window.spArchiveApi.onLog((line) => setLogs((prev) => [...prev.slice(-299), line])), [])
  useEffect(() => window.spArchiveApi.onStage((next) => setStage(next)), [])
  const seq = useRef(0)
  const loadSummary = useCallback(async (folder: string, manualPath?: string) => {
    const ticket = ++seq.current
    setLoading(true)
    setExcelPath('')
    setPreview(null)
    setResult(null)
    setError('')
    try {
      const found = manualPath ? { path: manualPath, canceled: false } : await window.spArchiveApi.findTodaySummary(folder)
      if (ticket !== seq.current) return
      if (found.canceled) {
        setError('未找到当天汇总，请手动选择 Excel')
        return
      }
      const data = await window.spArchiveApi.preview(found.path)
      if (ticket !== seq.current) return
      setPreview(data)
      setExcelPath(found.path)
    } catch (loadError) {
      if (ticket !== seq.current) return
      setError((loadError as Error).message)
    } finally {
      if (ticket === seq.current) setLoading(false)
    }
  }, [])

  const applyConfig = useCallback(async (next: ToolConfigResult) => {
    setError('')
    setResult(null)
    setConfig(next)
    setConfigPath(next.configPath)
    setArchiveBase(next.profile.archiveBasePrefix)
    setCompanyFolder(next.profile.archiveCompanyFolder)
    await loadSummary(next.profile.todayFileFolder)
  }, [loadSummary])

  const pendingChange = useRef(false)
  const initialized = useRef(false)
  useEffect(() => {
    let current = true
    let generation = 0
    function reload() {
      if (running) {
        pendingChange.current = true
        return
      }
      pendingChange.current = false
      const version = ++generation
      window.spArchiveApi.loadConfig('').then(next => {
        if (current && generation === version) {
          initialized.current = true
          return applyConfig(next)
        }
      }).catch(() => {
        if (!current || generation !== version) return
        setConfig(null)
        setConfigPath('')
        setError('请先在应用配置中导入用户配置')
      })
    }
    if (!initialized.current || pendingChange.current) reload()
    window.addEventListener('toolbox:settings-changed', reload)
    return () => {
      current = false
      window.removeEventListener('toolbox:settings-changed', reload)
    }
  }, [applyConfig, running])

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
    await loadSummary(config.profile.todayFileFolder)
  }

  async function pickExcel() {
    const picked = await window.spArchiveApi.pickExcel()
    if (!picked.canceled) await loadSummary('', picked.path)
  }

  async function pickArchiveBase() {
    const picked = await window.spArchiveApi.pickFolder()
    if (!picked.canceled) setArchiveBase(picked.path)
  }

  const failedCount = result?.items.filter(item => item.status.startsWith('存档失败') || item.uploadStatus.startsWith('失败')).length ?? 0
  const reviewCount = result?.stats.uploadPending ?? 0
  const retry = (failedCount || reviewCount) && !running && lastInput === fingerprint ? () => void run(true) : undefined
  function cancel() {
    if (!running || canceling) return
    if (slot.state === 'waiting') {
      slot.finish()
      setRunning(false)
      return
    }
    setCanceling(true)
    void window.workspaceApi.cancelLocal('sp-archive').catch(() => {
      setCanceling(false)
      setError('无法取消任务，请等待当前操作结束')
    })
  }
  const stages: Record<string, string> = { read: '读取汇总', archive: '本地存档', browser: '打开浏览器', upload: '项目上传', writeback: '写出结果' }
  const archivePhase = canceling ? 'cancelling' : ['archive', 'upload', 'writeback'].includes(stage) ? 'writing' : running ? 'processing' : undefined
  useToolTask('sp-archive', {
    queueState: controls.queueState,
    running, retry: failedCount ? retry : undefined, cancel: canceling ? undefined : cancel,
    phase: archivePhase,
    detail: canceling ? '等待当前步骤结束' : stages[stage],
    outcome: stageError ? (error.includes('任务已取消') ? 'cancelled' : 'failed')
      : failedCount ? (failedCount === result?.items.length ? 'failed' : 'partial')
      : reviewCount ? 'warning' : !result?.items.length ? 'skipped' : 'success',
  })

  async function run(retryFailed = false) {
    if (running || !excelPath || !archiveBase || !configPath) return
    if (loading || !preview || (!enableUpload && !enableArchive)) return
    if ((writeBack || enableUpload) && !window.confirm([
      enableUpload && (retryFailed ? '将先核对远端文件。只重试明确未提交的失败项，待核对项不会再次上传。' : '将上传选定汇总中的项目文件。'),
      writeBack && '将备份并回写原 Excel。',
      '确认执行？',
    ].filter(Boolean).join('\n'))) return
    setLastInput(fingerprint)
    setCanceling(false)
    setResult(null)
    setRunning(true)
    setStage('read')
    setStageError(false)
    setError('')
    setLogs([])
    try {
      if (!await slot.enter()) return
      setResult(
        await window.spArchiveApi.run({
          excelPath,
          archiveBase,
          companyFolder,
          writeBack,
          configPath,
          retryFailed,
          enableArchive,
          enableUpload,
        }),
      )
    } catch (runError) {
      setStageError(true)
      setError((runError as Error).message)
    } finally {
      slot.finish()
      setCanceling(false)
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
    run: () => run(),
    retry,
    cancel,
    canceling,
    showOutput,
  }
}
