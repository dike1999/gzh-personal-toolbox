import { Copy, Save, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import './ParameterPresets.css'

export interface ParameterPreset<T> {
  id: string
  name: string
  value: T
}

interface Props<T> {
  storageKey: string
  value: T
  onApply: (value: T) => void
  disabled?: boolean
  label?: string
}

function readPresets<T>(storageKey: string): ParameterPreset<T>[] {
  try {
    const raw = localStorage.getItem(storageKey)
    const parsed = raw ? JSON.parse(raw) : []
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item) => item && typeof item.id === 'string' && typeof item.name === 'string')
  } catch {
    return []
  }
}

export default function ParameterPresets<T>({ storageKey, value, onApply, disabled = false, label = '参数预设' }: Props<T>) {
  const [presets, setPresets] = useState<ParameterPreset<T>[]>(() => readPresets<T>(storageKey))
  const [selected, setSelected] = useState('')
  const [name, setName] = useState('')
  const current = useMemo(() => presets.find((preset) => preset.id === selected), [presets, selected])

  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(presets))
    if (selected && !presets.some((preset) => preset.id === selected)) setSelected('')
  }, [presets, selected, storageKey])

  function save() {
    const trimmed = name.trim()
    if (!trimmed) return
    const next = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: trimmed, value }
    setPresets((items) => [...items.filter((item) => item.name !== trimmed), next].slice(-30))
    setSelected(next.id)
    setName('')
  }

  function duplicate() {
    if (!current) return
    setName(`${current.name} 副本`)
  }

  function remove() {
    if (!current) return
    setPresets((items) => items.filter((item) => item.id !== current.id))
  }

  return (
    <section className="parameter-presets" aria-label={label}>
      <div className="parameter-presets-head">
        <span>{label}</span>
        <small>仅保存在此设备</small>
      </div>
      <div className="parameter-presets-row">
        <select value={selected} disabled={disabled || !presets.length} aria-label="选择参数预设"
          onChange={(event) => setSelected(event.target.value)}>
          <option value="">选择已保存方案</option>
          {presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
        </select>
        <button type="button" title="应用预设" disabled={disabled || !current} onClick={() => current && onApply(current.value)}>应用</button>
        <button type="button" title="复制预设名称" disabled={disabled || !current} onClick={duplicate}><Copy size={14} /></button>
        <button type="button" title="删除预设" disabled={disabled || !current} onClick={remove}><Trash2 size={14} /></button>
      </div>
      <div className="parameter-presets-save">
        <input value={name} disabled={disabled} placeholder="保存当前设置为…" aria-label="预设名称"
          onChange={(event) => setName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') save() }} />
        <button type="button" title="保存当前参数" disabled={disabled || !name.trim()} onClick={save}><Save size={14} />保存</button>
      </div>
    </section>
  )
}
