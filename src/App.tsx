import { useEffect, useState } from 'react'
import type {
  PdfBatchResult,
  PdfErrorCode,
  PdfFileInfo,
  PdfOutputMode,
} from './shared/types'
import './App.css'

interface Failure {
  code: PdfErrorCode
  message: string
}

interface RunRecord {
  id: string
  at: number
  batch: PdfBatchResult
  outputMode: PdfOutputMode
  suffix: string
  outputDir: string
}

const TOOLS = [
  { id: 'virtual-print', name: '虚拟打印工具' },
  { id: 'watermark-print', name: '水印文件虚拟打印' },
  { id: 'ciphertext', name: '密文' },
  { id: 'auto-rename', name: '自动识别并重命名' },
  { id: 'auto-watermark', name: '自动打水印' },
]

type ThemeName = 'dark' | 'warm'

const THEMES: Array<{ id: ThemeName; label: string }> = [
  { id: 'dark', label: '深色' },
  { id: 'warm', label: '暖色' },
]

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

function formatTime(timestamp: number): string {
  const date = new Date(timestamp)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function dirOf(filePath: string): string {
  const index = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'))
  return index > 0 ? filePath.slice(0, index) : ''
}

function BellIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.7 21a2 2 0 0 1-3.4 0" />
    </svg>
  )
}

function GearIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 .9 1.7 1.7 0 0 0-1.7 1.5l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.5-1.7 1.7 1.7 0 0 0-.9-1 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-.9-1 1.7 1.7 0 0 0-1.5-1.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-.9 1.7 1.7 0 0 0 0-1.5V2.0a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 .9 1h.2a1.7 1.7 0 0 0 1 1 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.2a1.7 1.7 0 0 0 .9 1 1.7 1.7 0 0 0 1.5 0l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9.3Z" />
    </svg>
  )
}

function ThemeIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5a8.5 8.5 0 0 0 0 17V3.5Z" fill="currentColor" stroke="none" />
    </svg>
  )
}

function ToolboxMark() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 10.5h18v7.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <path d="M8.5 10.5V7.5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3" />
      <path d="M3 13.5h18" />
    </svg>
  )
}

function App() {
  const [toolIndex, setToolIndex] = useState(0)
  const [inputMode, setInputMode] = useState<'files' | 'folder'>('files')
  const [files, setFiles] = useState<PdfFileInfo[]>([])
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [folderPath, setFolderPath] = useState('')
  const [outputMode, setOutputMode] = useState<PdfOutputMode>('suffix')
  const [suffix, setSuffix] = useState('-已处理')
  const [outputDir, setOutputDir] = useState('')
  const [openAfterSave, setOpenAfterSave] = useState(false)
  const [pageCount, setPageCount] = useState<number | null>(null)
  const [hasSignature, setHasSignature] = useState(false)
  const [running, setRunning] = useState(false)
  const [batch, setBatch] = useState<PdfBatchResult | null>(null)
  const [reportOpen, setReportOpen] = useState(true)
  const [history, setHistory] = useState<RunRecord[]>([])
  const [historyOpen, setHistoryOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [themeMenuOpen, setThemeMenuOpen] = useState(false)
  const [theme, setTheme] = useState<ThemeName>(() =>
    localStorage.getItem('toolbox.theme') === 'warm' ? 'warm' : 'dark',
  )
  const [settingsWidth, setSettingsWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('toolbox.settingsWidth'))
    return Number.isFinite(saved) && saved >= 320 ? saved : 440
  })
  const [draggingSplit, setDraggingSplit] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [notice, setNotice] = useState('')

  const previewFile =
    files.find((file) => file.path === selectedPath) ?? files[0] ?? null
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0)
  const activeTool = TOOLS[toolIndex]
  const isVirtualPrint = activeTool.id === 'virtual-print'
  const activeTheme = THEMES.find((item) => item.id === theme) ?? THEMES[0]

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('toolbox.theme', theme)
  }, [theme])

  useEffect(() => {
    document.title = activeTool.name
  }, [activeTool])

  useEffect(() => {
    localStorage.setItem('toolbox.settingsWidth', String(settingsWidth))
  }, [settingsWidth])

  function clampSettingsWidth(next: number): number {
    const body = document.querySelector('.workspace-body')
    const max = body
      ? Math.max(340, body.getBoundingClientRect().width - 280)
      : 680
    return Math.round(Math.min(Math.max(next, 340), max))
  }

  useEffect(() => {
    function handleResize() {
      if (window.innerWidth <= 860) return
      setSettingsWidth((prev) => clampSettingsWidth(prev))
    }
    handleResize()
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  function handleSplitterPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    const splitter = event.currentTarget
    const body = splitter.parentElement
    if (!body) return
    const rect = body.getBoundingClientRect()
    const startX = event.clientX
    const startWidth = settingsWidth
    splitter.setPointerCapture(event.pointerId)
    setDraggingSplit(true)

    function handleMove(moveEvent: PointerEvent) {
      const delta = startX - moveEvent.clientX
      const max = Math.max(340, rect.width - 280)
      setSettingsWidth(
        Math.round(Math.min(Math.max(startWidth + delta, 340), max)),
      )
    }

    function finish() {
      setDraggingSplit(false)
      splitter.removeEventListener('pointermove', handleMove)
      splitter.removeEventListener('pointerup', finish)
      splitter.removeEventListener('pointercancel', finish)
      if (splitter.hasPointerCapture(event.pointerId)) {
        splitter.releasePointerCapture(event.pointerId)
      }
    }

    splitter.addEventListener('pointermove', handleMove)
    splitter.addEventListener('pointerup', finish)
    splitter.addEventListener('pointercancel', finish)
  }

  function handleSplitterKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    setSettingsWidth((prev) =>
      clampSettingsWidth(prev + (event.key === 'ArrowLeft' ? 24 : -24)),
    )
  }

  useEffect(() => {
    if (!settingsOpen) return
    function handleOutsideClick(event: MouseEvent) {
      if (!(event.target as Element).closest('.settings-wrap')) {
        setSettingsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [settingsOpen])

  useEffect(() => {
    setBatch(null)
    setFailure(null)
    setNotice('')
    setPageCount(null)
    setHasSignature(false)

    if (!previewFile) return

    let canceled = false
    window.pdfApi
      .inspect(previewFile.path)
      .then((inspected) => {
        if (canceled) return
        if (inspected.ok) {
          setPageCount(inspected.result.pageCount)
          setHasSignature(inspected.result.hasSignature)
        }
      })
      .catch(() => undefined)

    return () => {
      canceled = true
    }
  }, [previewFile])

  async function handlePickFiles() {
    const picked = await window.pdfApi.pickFiles()
    if (picked.length === 0) return
    setInputMode('files')
    setFolderPath('')
    setFiles(picked)
    setSelectedPath(picked[0]?.path ?? null)
  }

  async function handlePickFolder() {
    const picked = await window.pdfApi.pickFolder()
    if (picked.canceled) return
    setInputMode('folder')
    setFolderPath(picked.folderPath)
    setFiles(picked.files)
    setSelectedPath(picked.files[0]?.path ?? null)
    if (picked.files.length === 0) {
      setNotice('该文件夹及其子文件夹中没有找到 PDF 文件。')
    }
  }

  async function handlePickOutputDir() {
    const picked = await window.pdfApi.pickOutputDir()
    if (!picked) return
    setOutputDir(picked)
  }

  function handleRemoveFile(filePath: string) {
    setFiles((prev) => {
      const next = prev.filter((file) => file.path !== filePath)
      if (filePath === selectedPath) {
        setSelectedPath(next[0]?.path ?? null)
      }
      return next
    })
  }

  function handleClear() {
    setFiles([])
    setSelectedPath(null)
    setOutputDir('')
    setFolderPath('')
    setBatch(null)
    setFailure(null)
    setNotice('')
  }

  async function handleStart() {
    if (files.length === 0 || running) return
    if (outputMode === 'suffix' && !suffix.trim()) {
      setFailure({ code: 'invalid', message: '请填写后缀，例如 -已处理' })
      return
    }

    setRunning(true)
    setBatch(null)
    setFailure(null)
    setNotice('')
    try {
      const response = await window.pdfApi.runBatch(
        files.map((file) => file.path),
        { outputMode, suffix, outputDir },
      )
      if (response.ok) {
        setBatch(response.result)
        setReportOpen(true)
        setHistoryOpen(false)
        setHistory((prev) => [
          {
            id: `${Date.now()}`,
            at: Date.now(),
            batch: response.result,
            outputMode,
            suffix,
            outputDir,
          },
          ...prev,
        ])
        if (openAfterSave && response.result.items.length === 1) {
          const outputPath = response.result.items[0].outputPath
          if (outputPath) await window.pdfApi.openPath(outputPath)
        }
      } else {
        setFailure({ code: response.code, message: response.message })
      }
    } catch (error) {
      setFailure({ code: 'unknown', message: (error as Error).message })
    } finally {
      setRunning(false)
    }
  }

  const outputHint =
    outputMode === 'overwrite'
      ? '处理结果直接覆盖原文件，源文件不可恢复，请提前备份。'
      : `原文件保持不变，新文件命名为「原名${suffix.trim() || '-xxx'}.pdf」${
          outputDir ? `，输出到 ${outputDir}` : '，输出到各自原目录'
        }。`

  return (
    <div className="app-shell">
      <aside className="tool-rail">
        <div className="rail-brand">
          <span className="rail-mark">
            <ToolboxMark />
          </span>
          <span className="rail-name">GZH · 个人工具箱</span>
        </div>

        <nav className="tool-nav" aria-label="小工具列表">
          {TOOLS.map((tool, index) => {
            const active = index === toolIndex
            const open = tool.id === 'virtual-print'
            return (
              <button
                key={tool.id}
                className={`tool-entry${active ? ' is-active' : ''}`}
                onClick={() => setToolIndex(index)}
                disabled={running}
                aria-current={active ? 'page' : undefined}
              >
                <span className="tool-entry-index">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span className="tool-entry-name">{tool.name}</span>
                {!open && <span className="tool-entry-state">待开放</span>}
              </button>
            )
          })}
        </nav>

        <div
          className="settings-wrap"
          onMouseEnter={() => setSettingsOpen(true)}
          onMouseLeave={() => {
            setSettingsOpen(false)
            setThemeMenuOpen(false)
          }}
        >
          <button
            className={`settings-trigger${settingsOpen ? ' is-open' : ''}`}
            onClick={() => setSettingsOpen(true)}
            aria-expanded={settingsOpen}
          >
            <GearIcon />
            <span>设置</span>
          </button>

          {settingsOpen && (
            <div className="settings-menu">
              <div
                className="settings-theme"
                onMouseEnter={() => setThemeMenuOpen(true)}
                onMouseLeave={() => setThemeMenuOpen(false)}
              >
                <button
                  className="settings-row"
                  onClick={() => setThemeMenuOpen((prev) => !prev)}
                  aria-expanded={themeMenuOpen}
                >
                  <span className="settings-row-label">
                    <ThemeIcon />
                    主题
                  </span>
                  <span className="settings-row-value">
                    {activeTheme.label}
                    <span
                      className={`settings-chevron${themeMenuOpen ? ' is-open' : ''}`}
                      aria-hidden="true"
                    />
                  </span>
                </button>

                {themeMenuOpen && (
                  <div className="settings-sub">
                    {THEMES.map((item) => (
                      <button
                        key={item.id}
                        className={`settings-option${item.id === theme ? ' is-active' : ''}`}
                        onClick={() => {
                          setTheme(item.id)
                          setThemeMenuOpen(false)
                        }}
                      >
                        <span>{item.label}</span>
                        {item.id === theme && <span aria-hidden="true">✓</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </aside>

      <main className="workspace">
        <div
          className={`workspace-body${draggingSplit ? ' is-resizing' : ''}`}
          style={{ '--settings-width': `${settingsWidth}px` } as React.CSSProperties}
        >
          {isVirtualPrint ? (
            <>
              <section className="preview-pane">
                <div className="preview-bar">
                  <span className="preview-name" title={previewFile?.path}>
                    {previewFile?.name ?? '未选择文件'}
                  </span>
                  <span className="preview-readouts">
                    <span className="readout">{files.length} 文件</span>
                    <span className="readout">{formatSize(totalBytes)}</span>
                    {previewFile && pageCount ? (
                      <span className="readout">{pageCount} 页</span>
                    ) : null}
                  </span>
                </div>

                <div className="preview-stage">
                  {previewFile ? (
                    <iframe
                      key={previewFile.path}
                      className="pdf-frame"
                      title={previewFile.name}
                      src={`pdfview://local/?path=${encodeURIComponent(previewFile.path)}`}
                    />
                  ) : (
                    <div className="preview-empty">
                      <span className="preview-empty-code">PDF</span>
                      <p className="preview-empty-title">还没有待预览的文件</p>
                      <span className="preview-empty-hint">
                        选择单个、多个 PDF，或一个包含子文件夹的整个目录
                      </span>
                    </div>
                  )}
                </div>
              </section>

              <div
                className={`splitter${draggingSplit ? ' is-dragging' : ''}`}
                role="separator"
                aria-orientation="vertical"
                aria-label="拖动调整设置面板宽度"
                tabIndex={0}
                onPointerDown={handleSplitterPointerDown}
                onKeyDown={handleSplitterKeyDown}
                onLostPointerCapture={() => setDraggingSplit(false)}
                onDoubleClick={() => setSettingsWidth(clampSettingsWidth(440))}
              />

              <section className="settings-pane">
              <div className="field-block">
                <div className="field-label-row">
                  <span className="setting-label">选择文件</span>
                  <div className="segmented">
                    <button
                      className={inputMode === 'files' ? 'is-active' : ''}
                      onClick={handlePickFiles}
                      disabled={running}
                    >
                      单个 / 多个文件
                    </button>
                    <button
                      className={inputMode === 'folder' ? 'is-active' : ''}
                      onClick={handlePickFolder}
                      disabled={running}
                    >
                      整个文件夹
                    </button>
                  </div>
                </div>

                <div className="pick-summary">
                  {inputMode === 'folder' ? (
                    folderPath ? (
                      <span className="pick-path">
                        {folderPath}
                        <span className="pick-count">
                          {files.length} 个 PDF · {formatSize(totalBytes)}
                        </span>
                      </span>
                    ) : (
                      <span className="pick-placeholder">
                        选择文件夹，自动包含子文件夹中的 PDF
                      </span>
                    )
                  ) : files.length > 0 ? (
                    <span className="pick-path">
                      {files.length === 1
                        ? `${files[0].name}${pageCount ? ` · ${pageCount} 页` : ''}`
                        : `共 ${files.length} 个文件`}
                      <span className="pick-count">{formatSize(totalBytes)}</span>
                    </span>
                  ) : (
                    <span className="pick-placeholder">选择一个或多个 PDF 文件</span>
                  )}
                </div>
              </div>

              {files.length > 0 && (
                <ul className="file-list">
                  {files.map((file) => (
                    <li
                      key={file.path}
                      className={`file-item${file.path === previewFile?.path ? ' is-selected' : ''}`}
                      onClick={() => setSelectedPath(file.path)}
                    >
                      <span className="file-item-name" title={file.path}>
                        {file.relativePath || file.name}
                      </span>
                      <span className="file-item-size">{formatSize(file.size)}</span>
                      <button
                        className="file-item-remove"
                        onClick={(event) => {
                          event.stopPropagation()
                          handleRemoveFile(file.path)
                        }}
                        disabled={running}
                        title="移除"
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="field-block">
                <span className="setting-label">保存</span>

                <div className="spec-rows">
                  <div className="spec-row">
                    <span className="spec-key">保存方式</span>
                    <div className="segmented">
                      <button
                        className={outputMode === 'overwrite' ? 'is-active' : ''}
                        onClick={() => setOutputMode('overwrite')}
                        disabled={running}
                      >
                        覆盖原文件
                      </button>
                      <button
                        className={outputMode === 'suffix' ? 'is-active' : ''}
                        onClick={() => setOutputMode('suffix')}
                        disabled={running}
                      >
                        添加后缀
                      </button>
                    </div>
                  </div>

                  <div className={`spec-row${outputMode === 'suffix' ? '' : ' is-muted'}`}>
                    <span className="spec-key">后缀名</span>
                    <input
                      className="suffix-input"
                      value={suffix}
                      onChange={(event) => setSuffix(event.target.value)}
                      placeholder="-已处理"
                      disabled={running || outputMode !== 'suffix'}
                    />
                  </div>

                  <button
                    type="button"
                    className={`spec-row spec-row-action${
                      outputMode === 'suffix' ? '' : ' is-muted'
                    }`}
                    onClick={handlePickOutputDir}
                    disabled={running || outputMode !== 'suffix'}
                  >
                    <span className="spec-key">输出位置</span>
                    <span className="folder-path" title={outputDir}>
                      {outputDir || '默认：原文件目录'}
                    </span>
                  </button>
                </div>
              </div>

              <label className="check-row">
                <span>处理完成后打开 PDF</span>
                <input
                  type="checkbox"
                  checked={openAfterSave}
                  onChange={(event) => setOpenAfterSave(event.target.checked)}
                />
              </label>

              <div className="settings-hint">
                {files.length === 0
                  ? '先选择要处理的 PDF 文件，或选择一个包含 PDF 的文件夹。'
                  : `将处理 ${files.length} 个文件：${outputHint}`}
              </div>

              {hasSignature && files.length > 0 && (
                <div className="settings-hint is-warn">
                  检测到数字签名：处理后会剥离签名结构，原签名失效，仍可继续执行。
                </div>
              )}

              <div className="settings-foot">
                <button className="btn-clear" onClick={handleClear} disabled={running}>
                  清空
                </button>
                <button
                  className="btn-primary"
                  onClick={handleStart}
                  disabled={files.length === 0 || running}
                >
                  {running
                    ? '正在处理…'
                    : `开始虚拟打印${files.length > 1 ? `（${files.length}）` : ''}`}
                </button>
              </div>
              </section>
            </>
          ) : (
            <div className="blank-page" />
          )}
        </div>
      </main>

      {batch && isVirtualPrint && reportOpen && (
        <section className="report">
          <header className="report-head">
            <span className="report-title">
              处理完成 · 成功 {batch.succeeded} / {batch.total}
              {batch.failed > 0 ? ` · 失败 ${batch.failed}` : ''}
            </span>
            <span className="report-meta">{batch.durationMs} ms</span>
            <div className="report-actions">
              {batch.items.length === 1 && batch.items[0].outputPath && (
                <>
                  <button
                    className="status-link"
                    onClick={() => window.pdfApi.openPath(batch.items[0].outputPath!)}
                  >
                    打开 PDF
                  </button>
                  <button
                    className="status-link"
                    onClick={() => window.pdfApi.showInFolder(batch.items[0].outputPath!)}
                  >
                    打开文件夹
                  </button>
                </>
              )}
            </div>
            <button
              className="icon-btn report-close"
              onClick={() => setReportOpen(false)}
              title="关闭通知"
            >
              ×
            </button>
          </header>

          {batch.items.length === 1 && batch.items[0].ok && batch.items[0].result ? (
            <>
              <ul className="check-list">
                {batch.items[0].result.checks.map((check) => (
                  <li key={check.id} className={`check ${check.status}`}>
                    <span className="check-icon">
                      {check.status === 'ok'
                        ? '✓'
                        : check.status === 'warn'
                          ? '!'
                          : check.status === 'error'
                            ? '×'
                            : 'i'}
                    </span>
                    <span className="check-label">{check.label}</span>
                    <span className="check-detail">{check.detail}</span>
                  </li>
                ))}
              </ul>
              <div className="report-path">{batch.items[0].outputPath}</div>
            </>
          ) : (
            <ul className="batch-list">
              {batch.items.map((item) => (
                <li key={item.inputPath} className={`batch-item ${item.ok ? 'ok' : 'error'}`}>
                  <span className="batch-icon">{item.ok ? '✓' : '×'}</span>
                  <span className="batch-name" title={item.inputPath}>
                    {item.inputName}
                  </span>
                  <span className="batch-detail">
                    {item.ok ? item.outputPath : item.message}
                  </span>
                  {item.ok && item.outputPath && (
                    <button
                      className="status-link"
                      onClick={() => window.pdfApi.showInFolder(item.outputPath!)}
                    >
                      打开文件夹
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {isVirtualPrint && history.length > 0 && (
        <button
          className="report-fab"
          onClick={() => setHistoryOpen((prev) => !prev)}
          title={`历史通知（${history.length} 次）`}
        >
          <BellIcon />
          <span className="report-fab-badge">
            {history.length > 99 ? '99+' : history.length}
          </span>
        </button>
      )}

      {isVirtualPrint && historyOpen && (
        <section className="history-panel">
          <header className="history-head">
            <span>历史通知</span>
            <button
              className="icon-btn"
              onClick={() => setHistoryOpen(false)}
              title="关闭"
            >
              ×
            </button>
          </header>
          <ul className="history-list">
            {history.map((record) => (
              <li key={record.id}>
                <button
                  className="history-item"
                  onClick={() => {
                    setBatch(record.batch)
                    setReportOpen(true)
                    setHistoryOpen(false)
                  }}
                >
                  <span className="history-time">{formatTime(record.at)}</span>
                  <span className="history-summary">
                    成功 {record.batch.succeeded} / {record.batch.total}
                    {record.batch.failed > 0 ? ` · 失败 ${record.batch.failed}` : ''}
                  </span>
                  <span className="history-meta">
                    {record.outputMode === 'overwrite'
                      ? '覆盖原文件'
                      : `后缀 ${record.suffix || '-xxx'}`}
                    {` · ${record.outputDir || dirOf(record.batch.items[0]?.outputPath ?? '')}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {notice && isVirtualPrint && !batch && (
        <div className="status-bar is-info">
          <span className="status-text">{notice}</span>
        </div>
      )}

      {failure && isVirtualPrint && (
        <div className="status-bar is-error">
          <span className="status-text">{failure.message}</span>
        </div>
      )}
    </div>
  )
}

export default App
