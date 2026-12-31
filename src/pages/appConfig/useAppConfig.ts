import { useEffect, useState } from 'react'
import type {
  LegacyConfigShape,
  RaProcessSettings,
  SensitiveSettingsResult,
} from '../../shared/types'

export type ConfigViewMode = 'visual' | 'json'

const VIEW_MODE_KEY = 'toolbox.appConfigViewMode'

function loadViewMode(): ConfigViewMode {
  const saved = localStorage.getItem(VIEW_MODE_KEY)
  return saved === 'visual' ? 'visual' : 'json'
}

export interface AppConfigModel {
  result: SensitiveSettingsResult | null
  username: string
  legacyText: string
  raText: string
  legacyDraft: LegacyConfigShape
  raDraft: RaProcessSettings | null
  viewMode: ConfigViewMode
  saving: boolean
  message: string
  error: string
  setUsername: (value: string) => void
  setLegacyText: (value: string) => void
  setRaText: (value: string) => void
  setViewMode: (mode: ConfigViewMode) => void
  updateLegacyDraft: (next: LegacyConfigShape) => void
  updateRaDraft: (next: RaProcessSettings) => void
  reload: () => Promise<void>
  importLegacy: () => Promise<void>
  importRaProcess: () => Promise<void>
  importAll: () => Promise<void>
  save: () => Promise<void>
  exportSettings: () => Promise<void>
}

export function useAppConfig(): AppConfigModel {
  const [result, setResult] = useState<SensitiveSettingsResult | null>(null)
  const [username, setUsername] = useState('')
  const [legacyText, setLegacyText] = useState('')
  const [raText, setRaText] = useState('')
  const [legacyDraft, setLegacyDraft] = useState<LegacyConfigShape>({})
  const [raDraft, setRaDraft] = useState<RaProcessSettings | null>(null)
  const [viewMode, setViewModeState] = useState<ConfigViewMode>(loadViewMode)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  function applyResult(next: SensitiveSettingsResult) {
    window.dispatchEvent(new Event('toolbox:settings-changed'))
    setResult(next)
    setUsername(next.settings.username || '')
    setLegacyText(
      next.settings.legacyConfig ? JSON.stringify(next.settings.legacyConfig, null, 2) : '',
    )
    setRaText(
      next.settings.raProcess ? JSON.stringify(next.settings.raProcess, null, 2) : '',
    )
    setLegacyDraft((next.settings.legacyConfig as LegacyConfigShape) ?? {})
    setRaDraft(next.settings.raProcess ?? null)
  }

  function updateLegacyDraft(next: LegacyConfigShape) {
    setLegacyDraft(next)
    setLegacyText(JSON.stringify(next, null, 2))
  }

  function updateRaDraft(next: RaProcessSettings) {
    setRaDraft(next)
    setRaText(JSON.stringify(next, null, 2))
  }

  function setViewMode(mode: ConfigViewMode) {
    if (mode === viewMode) return
    if (mode === 'visual') {
      try {
        setLegacyDraft(
          legacyText.trim() ? (JSON.parse(legacyText) as LegacyConfigShape) : {},
        )
        setRaDraft(
          raText.trim() ? (JSON.parse(raText) as RaProcessSettings) : null,
        )
        setError('')
      } catch (parseError) {
        setError(`JSON 解析失败，无法切换到可视化：${(parseError as Error).message}`)
        return
      }
    }
    setViewModeState(mode)
    localStorage.setItem(VIEW_MODE_KEY, mode)
  }

  async function reload() {
    setError('')
    try {
      applyResult(await window.settingsApi.get())
    } catch (loadError) {
      setError((loadError as Error).message)
    }
  }

  useEffect(() => {
    void reload()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function importLegacy() {
    setError('')
    const picked = await window.settingsApi.pickJson()
    if (picked.canceled) return
    try {
      const next = await window.settingsApi.importFile('legacy', picked.path)
      if (!next) return
      applyResult(next)
      setMessage('用户配置已保存到应用存储')
    } catch (importError) {
      setError((importError as Error).message)
    }
  }

  async function importRaProcess() {
    setError('')
    const picked = await window.settingsApi.pickJson()
    if (picked.canceled) return
    try {
      const next = await window.settingsApi.importFile('raProcess', picked.path)
      if (!next) return
      applyResult(next)
      setMessage('RA Process 规则已保存到应用存储')
    } catch (importError) {
      setError((importError as Error).message)
    }
  }

  async function importAll() {
    setError('')
    setMessage('')
    const picked = await window.settingsApi.pickJson()
    if (picked.canceled) return
    try {
      const next = await window.settingsApi.importFile('all', picked.path)
      if (!next) return
      applyResult(next)
      setMessage('完整配置已保存到应用存储')
    } catch (importError) {
      setError((importError as Error).message)
    }
  }

  async function save() {
    if (!result) return
    setSaving(true)
    setError('')
    setMessage('')
    try {
      let raProcess: RaProcessSettings | undefined
      let legacyConfig: Record<string, unknown> | undefined
      if (viewMode === 'json') {
        if (raText.trim()) raProcess = JSON.parse(raText) as RaProcessSettings
        if (legacyText.trim()) {
          legacyConfig = JSON.parse(legacyText) as Record<string, unknown>
        }
      } else {
        raProcess = raDraft ?? undefined
        legacyConfig = Object.keys(legacyDraft).length
          ? (legacyDraft as Record<string, unknown>)
          : undefined
      }
      const next = await window.settingsApi.save({
        ...result.settings,
        username: username || undefined,
        legacyConfig,
        raProcess,
      })
      applyResult(next)
      setMessage('已保存到应用存储')
    } catch (saveError) {
      setError((saveError as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function exportSettings() {
    const exported = await window.settingsApi.exportFile()
    if (!exported.canceled) setMessage(`已导出：${exported.path}`)
  }

  return {
    result,
    username,
    legacyText,
    raText,
    legacyDraft,
    raDraft,
    viewMode,
    saving,
    message,
    error,
    setUsername,
    setLegacyText,
    setRaText,
    setViewMode,
    updateLegacyDraft,
    updateRaDraft,
    reload,
    importLegacy,
    importRaProcess,
    importAll,
    save,
    exportSettings,
  }
}
