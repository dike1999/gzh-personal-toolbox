import { useEffect, useState } from 'react'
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
  const [recursive, setRecursive] = useState(true)
  const [downloadTracking, setDownloadTracking] = useState(true)
  const [createOutlookDrafts, setCreateOutlookDraftsEnabled] = useState(true)
  const [exportEmlBackup, setExportEmlBackup] = useState(false)
  const [configPath, setConfigPath] = useState('')
  const [config, setConfig] = useState<ToolConfigResult | null>(null)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<EmailDraftRunResult | null>(null)
  const [error, setError] = useState('')
  const [logs, setLogs] = useState<string[]>([])
  const [stage, setStage] = useState('')
  const [stageError, setStageError] = useState(false)

  useEffect(() => window.emailDraftApi.onLog((line) => setLogs((prev) => [...prev, line])), [])
  useEffect(() => window.emailDraftApi.onStage((next) => setStage(next)), [])
  useEffect(() => {
    window.emailDraftApi
      .loadConfig('')
      .then(applyConfig)
      .catch(() =>
        setError('尚未导入用户配置，请先在左侧「应用配置」导入 config.json'),
      )
  }, [])

  async function applyConfig(next: ToolConfigResult) {
    setConfig(next)
    setConfigPath(next.configPath)
    setTrackingPath(next.profile.submissionTrackerPath)
    setLookupPath(next.profile.peopleMappingPath)
    setTodayFolder(next.profile.todayFileFolder)
    setOutputDir(next.profile.todayFileFolder)
    setSignatureName(next.profile.signatureName)
  }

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

  async function run() {
    if (running || !configPath || !trackingPath || !lookupPath || !todayFolder || !outputDir) return
    setRunning(true)
    setStage('download')
    setStageError(false)
    setError('')
    setLogs([])
    try {
      setResult(
        await window.emailDraftApi.run({
          trackingPath,
          lookupPath,
          todayFolder,
          outputDir,
          recursive,
          signatureName,
          configPath,
          downloadTracking,
          createOutlookDrafts,
          exportEmlBackup,
        }),
      )
    } catch (runError) {
      setStageError(true)
      setError((runError as Error).message)
    } finally {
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
    run,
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
