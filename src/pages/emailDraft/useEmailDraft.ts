import { useToolTask } from '../../hooks/useToolTask'
import { useBatchSlot } from '../../hooks/useBatchSlot'
import { usePreference } from '../../hooks/usePreference'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { EmailDraftRunResult, ToolConfigResult } from '../../shared/types'

export interface EmailDraftModel {
  trackingPath: string
  lookupPath: string
  todayFolder: string
  outputDir: string
  signatureName: string
  recursive: boolean
  downloadTracking: boolean
  createOutlookDrafts: boolean
  exportEmlBackup: boolean
  configPath: string
  config: ToolConfigResult | null
  running: boolean
  result: EmailDraftRunResult | null
  error: string
  logs: string[]
  stage: string
  stageError: boolean
  pickConfig: () => Promise<void>
  pickTracking: () => Promise<void>
  pickLookup: () => Promise<void>
  pickTodayFolder: () => Promise<void>
  pickOutputDir: () => Promise<void>
  setSignatureName: (value: string) => void
  setRecursive: (value: boolean) => void
  setDownloadTracking: (value: boolean) => void
  setCreateOutlookDrafts: (value: boolean) => void
  setExportEmlBackup: (value: boolean) => void
  cancel: () => void
  canceling: boolean
  retry: (() => void) | undefined
  run: () => Promise<void>
  showOutput: () => Promise<void>
  showDraft: (filePath: string) => Promise<void>
}

export function useEmailDraft(): EmailDraftModel {
  const [trackingPath, setTrackingPath] = useState('')
  const [lookupPath, setLookupPath] = useState('')
  const [todayFolder, setTodayFolder] = useState('')
  const [outputDir, setOutputDir] = useState('')
  const [signatureName, setSignatureName] = useState('')
  const [recursive, setRecursive] = usePreference('draft.recursive', true)
  const [downloadTracking, setDownloadTracking] = useState(false)
  const [createOutlookDrafts, setCreateOutlookDraftsEnabled] = useState(false)
  const [exportEmlBackup, setExportEmlBackup] = useState(false)
  const [configPath, setConfigPath] = useState('')
  const [config, setConfig] = useState<ToolConfigResult | null>(null)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<EmailDraftRunResult | null>(null)
  const [error, setError] = useState('')
  const [logs, setLogs] = useState<string[]>([])
  const [stage, setStage] = useState('')
  const [canceling, setCanceling] = useState(false)
  const [lastInput, setLastInput] = useState('')
  const fingerprint = JSON.stringify([trackingPath, lookupPath, todayFolder, outputDir, recursive, createOutlookDrafts, exportEmlBackup, signatureName, downloadTracking])
  const [stageError, setStageError] = useState(false)
  const { slot, controls } = useBatchSlot()

  useEffect(() => window.emailDraftApi.onLog((line) => setLogs((prev) => [...prev.slice(-299), line])), [])
  useEffect(() => window.emailDraftApi.onStage((next) => setStage(next)), [])
  const applyConfig = useCallback(async (next: ToolConfigResult) => {
    setError('')
    setResult(null)
    setConfig(next)
    setConfigPath(next.configPath)
    setTrackingPath(next.profile.submissionTrackerPath)
    setLookupPath(next.profile.peopleMappingPath)
    setTodayFolder(next.profile.todayFileFolder)
    setOutputDir(next.profile.todayFileFolder)
    setSignatureName(next.profile.signatureName)
  }, [])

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
      window.emailDraftApi.loadConfig('').then(next => {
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
    const picked = await window.emailDraftApi.pickConfig()
    if (picked.canceled) return
    try {
      await applyConfig(await window.emailDraftApi.loadConfig(picked.path))
    } catch (loadError) {
      setError((loadError as Error).message)
    }
  }

  async function pickExcel(setter: (value: string) => void) {
    const picked = await window.emailDraftApi.pickExcel()
    if (!picked.canceled) setter(picked.path)
  }

  async function pickFolder(setter: (value: string) => void) {
    const picked = await window.emailDraftApi.pickFolder()
    if (!picked.canceled) setter(picked.path)
  }

  const failedCount = createOutlookDrafts ? result?.stats.skipped ?? 0 : 0
  const retry = failedCount && !running && lastInput === fingerprint ? () => void run(true) : undefined
  function cancel() {
    if (!running || canceling) return
    if (slot.state === 'waiting') {
      slot.finish()
      setRunning(false)
      return
    }
    setCanceling(true)
    void window.workspaceApi.cancelLocal('email-draft').catch(() => {
      setCanceling(false)
      setError('无法取消任务，请等待当前操作结束')
    })
  }
  const stages: Record<string, string> = { download: '导出报表', read: '读取业务表', scan: '扫描文件', match: '匹配联系人', draft: '创建草稿', writeback: '写出汇总' }
  const emailPhase = canceling ? 'cancelling' : ['draft', 'writeback'].includes(stage) ? 'writing' : running ? 'processing' : undefined
  useToolTask('email-draft', {
    queueState: controls.queueState,
    running, retry, cancel: canceling ? undefined : cancel,
    phase: emailPhase,
    detail: canceling ? '等待当前步骤结束' : stages[stage],
    outcome: stageError ? (error.includes('任务已取消') ? 'cancelled' : 'failed')
      : failedCount ? (failedCount === result?.stats.jobs ? 'failed' : 'partial')
      : result?.warnings.length ? 'warning' : 'success',
  })

  async function run(retryFailed = false) {
    if (running || !configPath || !trackingPath || !lookupPath || !todayFolder || !outputDir) return
    if (createOutlookDrafts && !window.confirm(retryFailed ? '仅重试失败的草稿，确认已检查 Outlook？' : '确认在 Outlook 中创建草稿？')) return
    setLastInput(fingerprint)
    setCanceling(false)
    setResult(null)
    setRunning(true)
    setStage('download')
    setStageError(false)
    setError('')
    setLogs([])
    try {
      if (!await slot.enter()) return
      setResult(
        await window.emailDraftApi.run({
          trackingPath,
          lookupPath,
          todayFolder,
          outputDir,
          recursive,
          signatureName,
          configPath,
          retryFailed,
          downloadTracking,
          createOutlookDrafts,
          exportEmlBackup,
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

  return {
    trackingPath,
    lookupPath,
    todayFolder,
    outputDir,
    signatureName,
    recursive,
    downloadTracking,
    createOutlookDrafts,
    exportEmlBackup,
    configPath,
    config,
    running,
    result,
    error,
    logs,
    stage,
    stageError,
    pickConfig,
    pickTracking: () => pickExcel(setTrackingPath),
    pickLookup: () => pickExcel(setLookupPath),
    pickTodayFolder: () => pickFolder(setTodayFolder),
    pickOutputDir: () => pickFolder(setOutputDir),
    setSignatureName,
    setRecursive,
    setDownloadTracking,
    setCreateOutlookDrafts: setCreateOutlookDraftsEnabled,
    setExportEmlBackup,
    run: () => run(),
    retry,
    cancel,
    canceling,
    showOutput: async () => {
      if (result?.outputExcelPath) {
        await window.emailDraftApi.showInFolder(result.outputExcelPath)
      }
    },
    showDraft: async (filePath: string) => {
      await window.emailDraftApi.showInFolder(filePath)
    },
  }
}
