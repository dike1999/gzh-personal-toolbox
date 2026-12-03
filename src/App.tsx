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

function App() {
  const [toolIndex, setToolIndex] = useState(0)
  const [toolMenuOpen, setToolMenuOpen] = useState(false)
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
  const [failure, setFailure] = useState<Failure | null>(null)
  const [notice, setNotice] = useState('')

  const previewFile =
    files.find((file) => file.path === selectedPath) ?? files[0] ?? null
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0)
  const activeTool = TOOLS[toolIndex]
  const isVirtualPrint = activeTool.id === 'virtual-print'

  useEffect(() => {
    if (!toolMenuOpen) return
    function handleOutsideClick(event: MouseEvent) {
      if (!(event.target as Element).closest('.tool-menu-wrap')) {
        setToolMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [toolMenuOpen])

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
    <div className="print-window">
      <div className="print-body">
        <section className="preview-pane">
          <div className="tool-switcher">
            <div className="tool-menu-wrap">
              <button
                className={`tool-toggle${toolMenuOpen ? ' open' : ''}`}
                onClick={() => setToolMenuOpen((prev) => !prev)}
                disabled={running}
                title="切换小工具"
              >
                <span className="tool-caret" />
              </button>
              {toolMenuOpen && (
                <ul className="tool-menu">
                  {TOOLS.map((tool, index) => (
                    <li key={tool.id}>
                      <button
                        className={`tool-menu-item${index === toolIndex ? ' active' : ''}`}
                        onClick={() => {
                          setToolIndex(index)
                          setToolMenuOpen(false)
                        }}
                      >
                        <span className="tool-menu-check">
                          {index === toolIndex ? '✓' : ''}
                        </span>
                        {tool.name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <span className="tool-name">{activeTool.name}</span>
          </div>

          <div className="preview-stage">
            {!isVirtualPrint ? (
              <div className="preview-empty">
                <div className="preview-empty-icon">{activeTool.name.slice(0, 2)}</div>
                <p>{activeTool.name}</p>
                <span>该工具暂未开放</span>
              </div>
            ) : previewFile ? (
              <iframe
                key={previewFile.path}
                className="pdf-frame"
                title={previewFile.name}
                src={`pdfview://local/?path=${encodeURIComponent(previewFile.path)}`}
              />
            ) : (
              <div className="preview-empty">
                <div className="preview-empty-icon">PDF</div>
                <p>选择 PDF 文件或文件夹后在这里预览</p>
                <span>支持单个、多个文件，以及含子文件夹的整个文件夹</span>
              </div>
            )}
          </div>
        </section>

        {isVirtualPrint ? (
          <section className="settings-pane">
          <header className="settings-head">
            <h1>虚拟打印工具</h1>
            <span className="page-count">
              {files.length > 0
                ? `${files.length} 个 PDF · ${formatSize(totalBytes)}`
                : previewFile && pageCount
                  ? `${pageCount} 页`
                  : ''}
            </span>
          </header>

          <div className="field-block">
            <div className="field-label-row">
              <span className="setting-label">选择文件</span>
              <div className="segmented">
                <button
                  className={inputMode === 'files' ? 'active' : ''}
                  onClick={handlePickFiles}
                  disabled={running}
                >
                  单个 / 多个文件
                </button>
                <button
                  className={inputMode === 'folder' ? 'active' : ''}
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
                    {folderPath} · {files.length} 个 PDF
                  </span>
                ) : (
                  <span className="pick-placeholder">选择文件夹，自动包含子文件夹中的 PDF</span>
                )
              ) : files.length > 0 ? (
                <span className="pick-path">
                  {files.length === 1 ? files[0].name : `共 ${files.length} 个文件`}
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
                  className={`file-item${file.path === previewFile?.path ? ' selected' : ''}`}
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

            <div className="save-options">
              <label
                className={`save-card${outputMode === 'overwrite' ? ' checked' : ''}`}
              >
                <input
                  type="radio"
                  name="output-mode"
                  checked={outputMode === 'overwrite'}
                  onChange={() => setOutputMode('overwrite')}
                  disabled={running}
                />
                <span className="save-card-text">覆盖原文件</span>
              </label>

              <div className="save-right">
                <label
                  className={`save-card${outputMode === 'suffix' ? ' checked' : ''}`}
                >
                  <input
                    type="radio"
                    name="output-mode"
                    checked={outputMode === 'suffix'}
                    onChange={() => setOutputMode('suffix')}
                    disabled={running}
                  />
                  <span className="save-card-text">添加后缀</span>
                </label>

                <div
                  className={`save-card suffix${outputMode === 'suffix' ? '' : ' disabled'}`}
                >
                  <span className="save-card-text">后缀名</span>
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
                  className={`save-card folder${outputMode === 'suffix' ? '' : ' disabled'}`}
                  onClick={handlePickOutputDir}
                  disabled={running || outputMode !== 'suffix'}
                >
                  <span className="save-card-text">选择文件夹</span>
                  <span className="folder-path" title={outputDir}>
                    {outputDir || '默认：原文件目录'}
                  </span>
                </button>
              </div>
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
            <div className="settings-hint warn">
              检测到数字签名：处理后会剥离签名结构，原签名失效，仍可继续执行。
            </div>
          )}

          <div className="settings-foot">
            <button className="btn-cancel" onClick={handleClear} disabled={running}>
              清空
            </button>
            <button
              className="btn-save"
              onClick={handleStart}
              disabled={files.length === 0 || running}
            >
              {running
                ? '正在处理…'
                : `开始虚拟打印${files.length > 1 ? `（${files.length}）` : ''}`}
            </button>
          </div>
          </section>
        ) : (
          <section className="settings-pane empty-tool">
            <h1>{activeTool.name}</h1>
            <span>功能开发中</span>
          </section>
        )}
      </div>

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
              className="report-close"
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
          <span className="report-fab-icon">🔔</span>
          <span className="report-fab-badge">{history.length > 99 ? '99+' : history.length}</span>
        </button>
      )}

      {isVirtualPrint && historyOpen && (
        <section className="history-panel">
          <header className="history-head">
            <span>历史通知</span>
            <button
              className="report-close"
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
        <div className="status-bar info">
          <span className="status-dot" />
          <span className="status-text">{notice}</span>
        </div>
      )}

      {failure && isVirtualPrint && (
        <div className="status-bar error">
          <span className="status-dot" />
          <span className="status-text">{failure.message}</span>
        </div>
      )}
    </div>
  )
}

export default App
