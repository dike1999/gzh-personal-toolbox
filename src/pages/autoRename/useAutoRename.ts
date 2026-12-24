import { useBatchSlot } from '../../hooks/useBatchSlot'
import { useFileDrop, mergeFiles } from '../../hooks/useFileQueue'
import { useToolTask } from '../../hooks/useToolTask'
import { useRenameHistory, remapFiles } from '../../hooks/useRenameHistory'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { PdfFileInfo, RenameItemResult, RenameResult } from '../../shared/types'

export type RenameSubmode = 'rules' | 'smart'
export type TemplateCategory = 'remove' | 'replace'

export interface RenameReplacement {
  find: string
  to: string
  scope: 'partial' | 'whole'
}

export interface RenameConfig {
  enableClean: boolean
  enableReplace: boolean
  enableAffix: boolean
  removeNumberPrefix: boolean
  removePrefix: string
  removeSuffix: string
  removeTexts: string
  trimSpaces: boolean
  replacements: RenameReplacement[]
  prefix: string
  suffix: string
}

export interface RenameTemplate {
  id: string
  name: string
  category: TemplateCategory
  config: RenameConfig
  uses: number
  updatedAt: number
}

export interface RenamePreviewRow {
  from: string
  fromName: string
  to: string
  toName: string
  changed: boolean
  duplicate: boolean
}

const TEMPLATE_KEY = 'toolbox.renameTemplates'

export const DEFAULT_RENAME_CONFIG: RenameConfig = {
  enableClean: true,
  enableReplace: true,
  enableAffix: true,
  removeNumberPrefix: true,
  removePrefix: '',
  removeSuffix: '',
  removeTexts: '',
  trimSpaces: true,
  replacements: [{ find: '注册证', to: 'license', scope: 'partial' }],
  prefix: '',
  suffix: '',
}

function loadTemplates(): RenameTemplate[] {
  try {
    const raw = localStorage.getItem(TEMPLATE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as RenameTemplate[]) : []
  } catch {
    return []
  }
}

function splitName(name: string): { stem: string; ext: string } {
  const index = name.lastIndexOf('.')
  if (index <= 0) return { stem: name, ext: '' }
  return { stem: name.slice(0, index), ext: name.slice(index) }
}

function cleanStem(rawStem: string, config: RenameConfig): string {
  let stem = rawStem

  if (config.enableClean) {
    if (config.removePrefix) {
      if (/\s$/.test(config.removePrefix)) {
        stem = stem.replace(/^[^\s]+\s+/, '')
      } else if (/^[A-Za-z0-9._-]+$/.test(config.removePrefix)) {
        stem = stem.replace(/^[^\s]+\s+/, '')
      } else {
        stem = stem.split(config.removePrefix).join('')
      }
    }
    if (config.removeSuffix) {
      if (/^\s/.test(config.removeSuffix)) {
        stem = stem.replace(/\s+[^\s]+$/, '')
      } else {
        stem = stem.split(config.removeSuffix).join('')
      }
    }
    if (config.removeNumberPrefix) {
      stem = stem.replace(/^\s*\d+(?:[.\-_ ]*\d+)*[.\-_ ]*/, '')
    }

    for (const text of config.removeTexts.split(/[,，\n]/)) {
      const target = text.trim()
      if (target) stem = stem.split(target).join('')
    }

    if (config.trimSpaces) {
      stem = stem.replace(/\s+/g, ' ').trim()
    }
  }

  if (config.enableReplace) {
    for (const replacement of config.replacements) {
      const find = replacement.find
      if (!find) continue
      if (replacement.scope === 'whole') {
        if (stem.includes(find)) stem = replacement.to
      } else {
        stem = stem.split(find).join(replacement.to)
      }
    }
  }

  if (config.enableAffix) {
    stem = `${config.prefix}${stem}${config.suffix}`
  }
  return stem || rawStem
}

function normalizeConfig(config: Partial<RenameConfig>): RenameConfig {
  return {
    ...DEFAULT_RENAME_CONFIG,
    ...config,
    enableClean: config.enableClean !== false,
    enableReplace: config.enableReplace !== false,
    enableAffix: config.enableAffix !== false,
  }
}

function parentDir(filePath: string): string {
  const index = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'))
  return index > 0 ? filePath.slice(0, index) : ''
}

function joinPath(dir: string, name: string): string {
  if (!dir) return name
  const separator = dir.includes('\\') ? '\\' : '/'
  return `${dir}${separator}${name}`
}

export interface AutoRenameModel {
  history: ReturnType<typeof useRenameHistory>
  checking: boolean
  conflicts: Record<string, string>
  progress: string
  cancel: () => void
  retry: () => Promise<void>
  recheck: () => void
  submode: RenameSubmode
  files: PdfFileInfo[]
  folderPath: string
  config: RenameConfig
  preview: RenamePreviewRow[]
  selected: Record<string, boolean>
  templates: RenameTemplate[]
  templateCategory: TemplateCategory
  templateName: string
  running: boolean
  result: RenameResult | null
  error: string
  setSubmode: (mode: RenameSubmode) => void
  setTemplateCategory: (category: TemplateCategory) => void
  setTemplateName: (name: string) => void
  pickFiles: () => Promise<void>
  pickFolder: () => Promise<void>
  clearFiles: () => void
  setConfig: (next: RenameConfig) => void
  toggleRow: (from: string) => void
  toggleAll: (checked: boolean) => void
  saveTemplate: () => void
  applyTemplate: (template: RenameTemplate) => void
  deleteTemplate: (id: string) => void
  execute: () => Promise<void>
}

export function useAutoRename(): AutoRenameModel {
  const [submode, setSubmode] = useState<RenameSubmode>('rules')
  const [files, setFiles] = useState<PdfFileInfo[]>([])
  const [folderPath, setFolderPath] = useState('')
  const [config, setConfig] = useState<RenameConfig>(DEFAULT_RENAME_CONFIG)
  const [selected, setSelected] = useState<Record<string, boolean>>({})
  const [templates, setTemplates] = useState<RenameTemplate[]>(loadTemplates)
  const [templateCategory, setTemplateCategory] = useState<TemplateCategory>('remove')
  const [templateName, setTemplateName] = useState('')
  const { slot, controls } = useBatchSlot()
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<RenameResult | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    localStorage.setItem(TEMPLATE_KEY, JSON.stringify(templates))
  }, [templates])

  const [checked, setChecked] = useState<RenameItemResult[]>([])
  const [version, setVersion] = useState(0)
  const [progress, setProgress] = useState({ done: 0, total: 0, detail: '' })
  const [cancelled, setCancelled] = useState(false)
  const cancelRef = useRef(false)
  const history = useRenameHistory('rename', moves => {
    setFiles(prev => remapFiles(prev, moves))
    setSelected({})
    setResult(null)
    setError('')
  })

  const preview = useMemo(() => {
    const rows: RenamePreviewRow[] = files.map((file) => {
      const { stem, ext } = splitName(file.name)
      const nextStem = cleanStem(stem, config)
      const toName = `${nextStem}${ext}`
      return {
        from: file.path,
        fromName: file.name,
        to: joinPath(parentDir(file.path), toName),
        toName,
        changed: toName !== file.name,
        duplicate: false,
      } satisfies RenamePreviewRow
    })

    const groups = new Map<string, RenamePreviewRow[]>()
    for (const row of rows) {
      if (!row.changed) continue
      const key = row.to.normalize('NFC').toLowerCase()
      groups.set(key, [...(groups.get(key) ?? []), row])
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue
      group.forEach((row, index) => {
        const { stem, ext } = splitName(row.toName)
        const toName = `${stem}-${String(index + 1).padStart(2, '0')}${ext}`
        row.toName = toName
        row.to = joinPath(parentDir(row.from), toName)
        row.duplicate = true
        row.changed = row.toName !== row.fromName
      })
    }
    return rows
  }, [files, config])

  const candidates = useMemo(() => preview.filter(row => row.changed && selected[row.from]), [preview, selected])
  const [validated, setValidated] = useState<RenamePreviewRow[]>([])
  const checking = candidates.length > 0 && validated !== candidates
  const conflicts = Object.fromEntries(checked.filter(item => !item.ok).map(item => [item.from, item.message || '冲突']))

  useEffect(() => {
    if (running) return
    let stale = false
    const timer = window.setTimeout(async () => {
      let results: RenameItemResult[] = []
      try {
        if (candidates.length) {
          const response = await window.pdfApi.previewRename(candidates.map(({ from, to }) => ({ from, to })))
          if (!response.ok) throw new Error()
          results = response.result.items
        }
      } catch {
        results = candidates.map(({ from, to }) => ({ from, to, ok: false, message: '预检失败，请重试' }))
      }
      if (!stale) {
        setChecked(results)
        setValidated(candidates)
      }
    }, 180)
    return () => { stale = true; clearTimeout(timer) }
  }, [candidates, running, version])

  function append(incoming: PdfFileInfo[], folder = '') {
    if (running || history.undoing || !incoming.length) return
    const next = mergeFiles(files, incoming)
    setFolderPath(files.length && folderPath !== folder ? '' : folder)
    setFiles(next)
    setSelected(prev => Object.fromEntries(next.map(file => [file.path, prev[file.path] ?? true])))
    setResult(null)
    setCancelled(false)
    setError('')
  }
  useFileDrop('auto-rename', running || history.undoing, incoming => append(incoming), () => files.map((file) => file.path))

  async function pickFiles() {
    append(await window.pdfApi.pickFiles())
  }

  async function pickFolder() {
    const picked = await window.pdfApi.pickFolder()
    if (!picked.canceled) append(picked.files, picked.folderPath)
  }

  function clearFiles() {
    setFiles([])
    setFolderPath('')
    setSelected({})
    setResult(null)
    setError('')
  }

  function toggleRow(from: string) {
    setSelected((prev) => ({ ...prev, [from]: !prev[from] }))
  }

  function toggleAll(checked: boolean) {
    setSelected(Object.fromEntries(files.map((file) => [file.path, checked])))
  }

  function saveTemplate() {
    const name = templateName.trim()
    if (!name) {
      setError('请先填写模板名称')
      return
    }
    const template: RenameTemplate = {
      id: `${Date.now()}`,
      name,
      category: templateCategory,
      config,
      uses: 0,
      updatedAt: Date.now(),
    }
    setTemplates((prev) => [template, ...prev])
    setTemplateName('')
    setError('')
  }

  function applyTemplate(template: RenameTemplate) {
    if (running) return
    setConfig(normalizeConfig(template.config))
    setTemplateCategory(template.category)
    setTemplates((prev) =>
      prev
        .map((item) =>
          item.id === template.id
            ? { ...item, uses: item.uses + 1, updatedAt: Date.now() }
            : item,
        )
        .sort((a, b) => b.uses - a.uses || b.updatedAt - a.updatedAt),
    )
    setResult(null)
  }

  function deleteTemplate(id: string) {
    setTemplates((prev) => prev.filter((item) => item.id !== id))
  }

  function cancel() {
    cancelRef.current = true
    slot.finish()
  }

  async function retry() {
    const failed = result?.items.filter(item => !item.ok)
    if (failed?.length) await run(failed)
  }

  async function run(pairs: RenameItemResult[]) {
    if (running || history.undoing || !history.ready || !pairs.length) return
    cancelRef.current = false
    setCancelled(false)
    setRunning(true)
    setResult(null)
    setError('')
    const items: RenameItemResult[] = []
    try {
      await slot.enter()
      for (const pair of pairs) {
        if (!await slot.checkpoint()) break
        if (cancelRef.current) break
        setProgress({ done: items.length, total: pairs.length, detail: pair.from.split(/[\\/]/).pop() || '' })
        try {
          const response = await window.pdfApi.rename([{ from: pair.from, to: pair.to, stamp: pair.stamp }])
          if (!response.ok || !response.result.items.length) throw new Error()
          const item = response.result.items[0]
          items.push({ ...item, stamp: item.stamp || pair.stamp })
        } catch {
          items.push({ ...pair, ok: false, message: '操作中断，请核对文件' })
        }
      }
      const moved = items.filter(item => item.ok)
      const failed = items.length - moved.length
      const interrupted = items.length < pairs.length
      setCancelled(interrupted)
      setProgress({ done: items.length, total: pairs.length, detail: interrupted ? '已取消' : '处理结束' })
      setResult({ total: pairs.length, renamed: moved.length, failed, items })
      const failure = items.find(item => !item.ok)
      if (failure) setError(failure.message || '存在失败项')
      setFiles(prev => remapFiles(prev, moved))
      const renamed = new Map(moved.map(item => [item.from, item.to]))
      setSelected(Object.fromEntries(files.map(({ path }) => [
        renamed.get(path) ?? path, !renamed.has(path) && !!selected[path],
      ])))
      await history.record(items)
    } finally {
      slot.finish()
      setRunning(false)
    }
  }
  useToolTask('auto-rename', {
    ...controls,
    running, ...progress, cancel,
    phase: checking ? 'inspecting' : running ? 'processing' : undefined,
    outcome: cancelled ? 'cancelled' : result?.failed ? result.renamed ? 'partial' : 'failed' : 'success',
    retry: result?.failed ? retry : undefined,
  })

  return {
    submode,
    files,
    folderPath,
    config,
    preview,
    selected,
    templates,
    templateCategory,
    templateName,
    running,
    result,
    error,
    setSubmode: mode => { if (!running) setSubmode(mode) },
    setTemplateCategory,
    setTemplateName,
    pickFiles,
    pickFolder,
    clearFiles,
    setConfig: next => { if (running) return; setConfig(next); setResult(null); setError('') },
    toggleRow,
    toggleAll,
    saveTemplate,
    applyTemplate,
    deleteTemplate,
    execute: () => checking || !candidates.length ? Promise.resolve() : run(checked.filter(item => item.ok)),
    retry, cancel, history, checking, conflicts,
    progress: `${progress.done} / ${progress.total} · ${progress.detail}`,
    recheck: () => { setValidated([]); setVersion(prev => prev + 1) },
  }
}
