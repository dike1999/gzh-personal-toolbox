import { useEffect, useMemo, useState } from 'react'
import type { PdfFileInfo, RenameResult } from '../../shared/types'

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
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<RenameResult | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    localStorage.setItem(TEMPLATE_KEY, JSON.stringify(templates))
  }, [templates])

  const preview = useMemo(() => {
    const rows = files.map((file) => {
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
      const key = row.to.toLowerCase()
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

  async function pickFiles() {
    const picked = await window.pdfApi.pickFiles()
    if (picked.length === 0) return
    setFiles(picked)
    setFolderPath('')
    setResult(null)
    setError('')
    setSelected(Object.fromEntries(picked.map((file) => [file.path, true])))
  }

  async function pickFolder() {
    const picked = await window.pdfApi.pickFolder()
    if (picked.canceled) return
    setFiles(picked.files)
    setFolderPath(picked.folderPath)
    setResult(null)
    setError('')
    setSelected(Object.fromEntries(picked.files.map((file) => [file.path, true])))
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

  async function execute() {
    const pairs = preview
      .filter((row) => row.changed && selected[row.from])
      .map((row) => ({ from: row.from, to: row.to }))
    if (pairs.length === 0) {
      setError('没有需要重命名的文件')
      return
    }

    setRunning(true)
    setError('')
    try {
      const response = await window.pdfApi.rename(pairs)
      if (!response.ok) {
        setError(response.message)
        return
      }
      setResult(response.result)
      const failures = response.result.items.filter((item) => !item.ok)
      if (failures.length > 0) {
        const firstName = failures[0].from.split(/[\\/]/).pop() ?? failures[0].from
        setError(`${firstName}：${failures[0].message ?? '重命名失败'}`)
      }
      const renamedMap = new Map(
        response.result.items
          .filter((item) => item.ok)
          .map((item) => [item.from, item.to]),
      )
      setFiles((prev) =>
        prev.map((file) => {
          const nextPath = renamedMap.get(file.path)
          if (!nextPath) return file
          const name = nextPath.split(/[\\/]/).pop() ?? file.name
          return { ...file, path: nextPath, name }
        }),
      )
      setSelected((prev) => {
        const next: Record<string, boolean> = {}
        for (const file of files) {
          const nextPath = renamedMap.get(file.path) ?? file.path
          next[nextPath] = prev[file.path] ?? true
        }
        return next
      })
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      setRunning(false)
    }
  }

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
    setSubmode,
    setTemplateCategory,
    setTemplateName,
    pickFiles,
    pickFolder,
    clearFiles,
    setConfig,
    toggleRow,
    toggleAll,
    saveTemplate,
    applyTemplate,
    deleteTemplate,
    execute,
  }
}
