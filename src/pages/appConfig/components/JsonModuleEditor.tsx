import { useEffect, useRef, useState } from 'react'
import './JsonModuleEditor.css'

interface JsonModuleEditorProps {
  title: string
  description?: string
  value: unknown
  rows?: number
  onChange: (next: unknown) => void
  onError: (message: string) => void
}

export default function JsonModuleEditor({
  title,
  description,
  value,
  rows = 8,
  onChange,
  onError,
}: JsonModuleEditorProps) {
  const [text, setText] = useState(() => JSON.stringify(value ?? null, null, 2))
  const [error, setError] = useState('')
  const lastValueRef = useRef(JSON.stringify(value ?? null))

  useEffect(() => {
    const serialized = JSON.stringify(value ?? null)
    if (serialized === lastValueRef.current) return
    lastValueRef.current = serialized
    setText(JSON.stringify(value ?? null, null, 2))
    setError('')
    onError('')
  }, [value, onError])

  function handleChange(nextText: string) {
    setText(nextText)
    if (!nextText.trim()) {
      const message = '内容不能为空'
      setError(message)
      onError(message)
      return
    }
    try {
      const parsed = JSON.parse(nextText) as unknown
      lastValueRef.current = JSON.stringify(parsed)
      setError('')
      onError('')
      onChange(parsed)
    } catch (parseError) {
      const message = `JSON 格式错误：${(parseError as Error).message}`
      setError(message)
      onError(message)
    }
  }

  return (
    <section className={`json-module${error ? ' has-error' : ''}`}>
      <header className="json-module-head">
        <div>
          <h4>{title}</h4>
          {description && <p>{description}</p>}
        </div>
        <span className="json-module-badge">JSON</span>
      </header>
      <textarea
        className="json-module-editor"
        value={text}
        rows={rows}
        onChange={(event) => handleChange(event.target.value)}
        spellCheck={false}
      />
      {error && <p className="json-module-error">{error}</p>}
    </section>
  )
}
