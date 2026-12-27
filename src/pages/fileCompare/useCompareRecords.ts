import { useCallback, useRef, useState } from 'react'
import type { CompareIdentityFields, CompareResult, FieldSourceMode } from './types'
import {
  buildExportPayload,
  pairKey,
  resolveComboIdentity,
  type CompareComboRecord,
  type CompareFileStamp,
  type CompareRecordVersion,
  type VersionReviewState,
} from './lib/records'

export interface RecordVersionInput {
  files: { a: CompareFileStamp; b: CompareFileStamp }
  result: CompareResult
  review: VersionReviewState
}

export interface CompareRecordsModel {
  recording: boolean
  combos: CompareComboRecord[]
  activeVersionId: string | null
  panelOpen: boolean
  exporting: boolean
  exportMessage: string
  exportError: string
  exportPath: string
  isRecording: () => boolean
  setRecording: (next: boolean) => void
  setPanelOpen: (open: boolean) => void
  recordActive: (input: RecordVersionInput) => string
  updateActive: (result: CompareResult, review: VersionReviewState) => void
  clearActive: () => void
  setBest: (comboId: string, versionId: string | null) => void
  deleteVersion: (comboId: string, versionId: string) => void
  deleteCombo: (comboId: string) => void
  clearAll: () => void
  toggleSelected: (comboId: string) => void
  setAllSelected: (selected: boolean) => void
  setFieldSource: (comboId: string, mode: FieldSourceMode) => void
  updateManualField: (comboId: string, key: keyof CompareIdentityFields, value: string) => void
  exportSelected: () => Promise<void>
  dismissExportNotice: () => void
  showExportInFolder: () => void
}

function newRecordId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function useCompareRecords(): CompareRecordsModel {
  const [recording, setRecordingState] = useState(false)
  const recordingRef = useRef(false)
  const [combos, setCombos] = useState<CompareComboRecord[]>([])
  const combosRef = useRef<CompareComboRecord[]>([])
  const [activeVersionId, setActiveVersionIdState] = useState<string | null>(null)
  const activeVersionIdRef = useRef<string | null>(null)
  const [panelOpen, setPanelOpenState] = useState(false)
  const [exporting, setExporting] = useState(false)
  const exportingRef = useRef(false)
  const [exportMessage, setExportMessage] = useState('')
  const [exportError, setExportError] = useState('')
  const [exportPath, setExportPath] = useState('')

  const mutateCombos = useCallback((updater: (previous: CompareComboRecord[]) => CompareComboRecord[]) => {
    const next = updater(combosRef.current)
    if (next === combosRef.current) return
    combosRef.current = next
    setCombos(next)
  }, [])

  const setActiveId = useCallback((id: string | null) => {
    activeVersionIdRef.current = id
    setActiveVersionIdState(id)
  }, [])

  const isRecording = useCallback(() => recordingRef.current, [])

  const setRecording = useCallback((next: boolean) => {
    recordingRef.current = next
    setRecordingState(next)
  }, [])

  const setPanelOpen = useCallback((open: boolean) => {
    setPanelOpenState(open)
  }, [])

  const recordActive = useCallback((input: RecordVersionInput): string => {
    const versionId = newRecordId()
    const comboId = newRecordId()
    const version: CompareRecordVersion = {
      id: versionId,
      createdAt: Date.now(),
      files: input.files,
      result: input.result,
      review: input.review,
    }
    const key = pairKey(input.files.a.path, input.files.b.path)
    mutateCombos((previous) => {
      const index = previous.findIndex((combo) => combo.key === key)
      if (index >= 0) {
        return previous.map((combo, comboIndex) => (
          comboIndex === index
            ? { ...combo, versions: [...combo.versions, version] }
            : combo
        ))
      }
      return [
        ...previous,
        {
          id: comboId,
          key,
          createdAt: version.createdAt,
          versions: [version],
          bestVersionId: null,
          fieldSource: 'auto' as FieldSourceMode,
          manualFields: null,
          selected: true,
        },
      ]
    })
    setActiveId(versionId)
    return versionId
  }, [mutateCombos, setActiveId])

  const updateActive = useCallback((result: CompareResult, review: VersionReviewState) => {
    const versionId = activeVersionIdRef.current
    if (!versionId) return
    mutateCombos((previous) => {
      let changed = false
      const next = previous.map((combo) => {
        if (!combo.versions.some((version) => version.id === versionId)) return combo
        changed = true
        return {
          ...combo,
          versions: combo.versions.map((version) => (
            version.id === versionId ? { ...version, result, review } : version
          )),
        }
      })
      return changed ? next : previous
    })
  }, [mutateCombos])

  const clearActive = useCallback(() => {
    setActiveId(null)
  }, [setActiveId])

  const setBest = useCallback((comboId: string, versionId: string | null) => {
    mutateCombos((previous) => previous.map((combo) => {
      if (combo.id !== comboId) return combo
      if (versionId !== null && !combo.versions.some((version) => version.id === versionId)) {
        return combo
      }
      return { ...combo, bestVersionId: versionId }
    }))
  }, [mutateCombos])

  const deleteVersion = useCallback((comboId: string, versionId: string) => {
    const target = combosRef.current.find((combo) => combo.id === comboId)
    if (!target || !target.versions.some((version) => version.id === versionId)) return
    const removedAll = target.versions.length <= 1
    if (versionId === activeVersionIdRef.current) setActiveId(null)
    mutateCombos((previous) => {
      if (removedAll) return previous.filter((combo) => combo.id !== comboId)
      return previous.map((combo) => (
        combo.id === comboId
          ? {
              ...combo,
              versions: combo.versions.filter((version) => version.id !== versionId),
              bestVersionId: combo.bestVersionId === versionId ? null : combo.bestVersionId,
            }
          : combo
      ))
    })
  }, [mutateCombos, setActiveId])

  const deleteCombo = useCallback((comboId: string) => {
    const target = combosRef.current.find((combo) => combo.id === comboId)
    if (!target) return
    if (target.versions.some((version) => version.id === activeVersionIdRef.current)) {
      setActiveId(null)
    }
    mutateCombos((previous) => previous.filter((combo) => combo.id !== comboId))
  }, [mutateCombos, setActiveId])

  const clearAll = useCallback(() => {
    mutateCombos(() => [])
    setActiveId(null)
  }, [mutateCombos, setActiveId])

  const toggleSelected = useCallback((comboId: string) => {
    mutateCombos((previous) => previous.map((combo) => (
      combo.id === comboId ? { ...combo, selected: !combo.selected } : combo
    )))
  }, [mutateCombos])

  const setAllSelected = useCallback((selected: boolean) => {
    mutateCombos((previous) => previous.map((combo) => ({ ...combo, selected })))
  }, [mutateCombos])

  const setFieldSource = useCallback((comboId: string, mode: FieldSourceMode) => {
    mutateCombos((previous) => previous.map((combo) => {
      if (combo.id !== comboId) return combo
      if (mode === 'manual') {
        if (combo.fieldSource === 'manual' && combo.manualFields) return combo
        return { ...combo, fieldSource: 'manual' as FieldSourceMode, manualFields: { ...resolveComboIdentity(combo).fields } }
      }
      return { ...combo, fieldSource: mode, manualFields: null }
    }))
  }, [mutateCombos])

  const updateManualField = useCallback((
    comboId: string,
    key: keyof CompareIdentityFields,
    value: string,
  ) => {
    mutateCombos((previous) => previous.map((combo) => {
      if (combo.id !== comboId) return combo
      const current = combo.fieldSource === 'manual' && combo.manualFields
        ? combo.manualFields
        : resolveComboIdentity(combo).fields
      return {
        ...combo,
        fieldSource: 'manual' as FieldSourceMode,
        manualFields: { ...current, [key]: value },
      }
    }))
  }, [mutateCombos])

  const dismissExportNotice = useCallback(() => {
    setExportMessage('')
    setExportError('')
    setExportPath('')
  }, [])

  const exportSelected = useCallback(async () => {
    if (exportingRef.current) return
    const payload = buildExportPayload(combosRef.current)
    if (!payload.combos.length) {
      setExportMessage('')
      setExportPath('')
      setExportError('请先勾选至少一个组合')
      return
    }
    exportingRef.current = true
    setExporting(true)
    setExportError('')
    setExportMessage('')
    setExportPath('')
    try {
      const response = await window.compareApi.exportExcel(payload)
      if (response.canceled) return
      if (!response.ok) {
        setExportError(response.message || '导出失败')
        return
      }
      setExportPath(response.path ?? '')
      setExportMessage(`已导出 ${payload.combos.length} 个组合到：${response.path ?? ''}`)
    } catch (cause) {
      setExportError(cause instanceof Error ? cause.message : '导出失败')
    } finally {
      exportingRef.current = false
      setExporting(false)
    }
  }, [])

  const showExportInFolder = useCallback(() => {
    if (exportPath) void window.compareApi.showExported(exportPath)
  }, [exportPath])

  return {
    recording,
    combos,
    activeVersionId,
    panelOpen,
    exporting,
    exportMessage,
    exportError,
    exportPath,
    isRecording,
    setRecording,
    setPanelOpen,
    recordActive,
    updateActive,
    clearActive,
    setBest,
    deleteVersion,
    deleteCombo,
    clearAll,
    toggleSelected,
    setAllSelected,
    setFieldSource,
    updateManualField,
    exportSelected,
    dismissExportNotice,
    showExportInFolder,
  }
}
