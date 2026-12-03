import { useState } from 'react'
import type { PdfErrorCode, PdfFileInfo, PdfRunResult } from './shared/types'
import './App.css'

interface Failure {
  code: PdfErrorCode
  message: string
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

function App() {
  const [file, setFile] = useState<PdfFileInfo | null>(null)
  const [pageCount, setPageCount] = useState<number | null>(null)
  const [outputDir, setOutputDir] = useState('')
  const [useSystemDialog, setUseSystemDialog] = useState(false)
  const [openAfterSave, setOpenAfterSave] = useState(false)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<PdfRunResult | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [notice, setNotice] = useState('')

  async function handlePickFile() {
    const picked = await window.pdfApi.pickPdf()
    if (!picked) return

    setFile(picked)
    setPageCount(null)
    setResult(null)
    setFailure(null)
    setNotice('')

    const inspected = await window.pdfApi.inspect(picked.path)
    if (inspected.ok) {
      setPageCount(inspected.result.pageCount)
      if (inspected.result.hasSignature) {
        setNotice('检测到数字签名：处理或打印后原签名会失效，仍可继续执行。')
      }
    } else {
      setFailure({ code: inspected.code, message: inspected.message })
    }
  }

  async function handlePickDir() {
    const picked = await window.pdfApi.pickOutputDir()
    if (!picked) return
    setOutputDir(picked)
  }

  function handleCancel() {
    setFile(null)
    setPageCount(null)
    setResult(null)
    setFailure(null)
    setNotice('')
  }

  async function handleSave() {
    if (!file || running) return

    if (useSystemDialog) {
      await window.pdfApi.print(file.path)
      setFailure(null)
      setResult(null)
      setNotice('已打开系统打印对话框，请选择「另存为 PDF」；该方式无法自动校验输出文件。')
      return
    }

    if (!outputDir) {
      setFailure({ code: 'invalid', message: '请先选择输出目录' })
      return
    }

    setRunning(true)
    setResult(null)
    setFailure(null)
    setNotice('')
    try {
      const response = await window.pdfApi.run(file.path, outputDir)
      if (response.ok) {
        setResult(response.result)
        if (openAfterSave) {
          await window.pdfApi.openPath(response.result.outputPath)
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

  return (
    <div className="print-window">
      <div className="print-toolbar">
        <button className="toolbar-btn" onClick={handlePickFile} disabled={running}>
          {file ? '更换 PDF' : '选择 PDF'}
        </button>
        {file && (
          <>
            <span className="toolbar-file">
              {file.name} · {formatSize(file.size)}
            </span>
            <button
              className="toolbar-btn ghost"
              onClick={() => window.pdfApi.preview(file.path)}
            >
              新窗口预览
            </button>
          </>
        )}
        <button
          className="toolbar-btn dir"
          onClick={handlePickDir}
          disabled={running || useSystemDialog}
        >
          {outputDir || '选择输出目录'}
        </button>
      </div>

      <div className="print-body">
        <section className="preview-pane">
          {file ? (
            <iframe
              key={file.path}
              className="pdf-frame"
              title={file.name}
              src={`pdfview://local/?path=${encodeURIComponent(file.path)}`}
            />
          ) : (
            <div className="preview-empty">
              <div className="preview-empty-icon">PDF</div>
              <p>选择一个 PDF 后在这里预览</p>
              <span>与 Chrome 相同的内置查看器</span>
            </div>
          )}
        </section>

        <section className="settings-pane">
          <header className="settings-head">
            <h1>打印</h1>
            <span className="page-count">{pageCount ? `${pageCount} 页` : ''}</span>
          </header>

          <div className="setting-row">
            <span className="setting-label">目标打印机</span>
            <div className={`fake-select${file ? '' : ' disabled'}`}>
              <span className="pdf-chip">PDF</span>
              <span className="select-value">另存为 PDF</span>
              <span className="caret">▾</span>
            </div>
          </div>

          <div className="setting-row">
            <span className="setting-label">页面</span>
            <div className={`fake-select${file ? '' : ' disabled'}`}>
              <span className="select-value">全部</span>
              <span className="caret">▾</span>
            </div>
          </div>

          <div className="setting-row">
            <span className="setting-label">每版打印页数</span>
            <div className={`fake-select${file ? '' : ' disabled'}`}>
              <span className="select-value">1</span>
              <span className="caret">▾</span>
            </div>
          </div>

          <label className="check-row">
            <span>使用系统对话框进行打印…(⌘P)</span>
            <input
              type="checkbox"
              checked={useSystemDialog}
              onChange={(event) => setUseSystemDialog(event.target.checked)}
            />
          </label>

          <label className="check-row">
            <span>使用预览程序打开 PDF</span>
            <input
              type="checkbox"
              checked={openAfterSave}
              onChange={(event) => setOpenAfterSave(event.target.checked)}
            />
          </label>

          <div className="settings-hint">
            {useSystemDialog
              ? '将打开 Chromium 查看器并弹出系统打印对话框，请选择「另存为 PDF」。'
              : file
                ? `将自动移除注释型 / 图层型水印，保存为 ${file.name.replace(/\.pdf$/i, '')}_cleaned.pdf`
                : '仅处理注释型与图层型水印；文字 / 图片浮层水印需要人工确认。'}
          </div>

          <div className="settings-foot">
            <button className="btn-cancel" onClick={handleCancel} disabled={running}>
              取消
            </button>
            <button
              className="btn-save"
              onClick={handleSave}
              disabled={!file || running}
            >
              {running ? '正在保存…' : '保存'}
            </button>
          </div>
        </section>
      </div>

      {result && (
        <section className="report">
          <header className="report-head">
            <span className="report-title">检测报告 · {result.outputName}</span>
            <span className="report-meta">
              {result.durationMs} ms · {formatSize(result.outputBytes)}
            </span>
            <div className="report-actions">
              <button
                className="status-link"
                onClick={() => window.pdfApi.openPath(result.outputPath)}
              >
                打开 PDF
              </button>
              <button
                className="status-link"
                onClick={() => window.pdfApi.showInFolder(result.outputPath)}
              >
                打开文件夹
              </button>
            </div>
          </header>
          <ul className="check-list">
            {result.checks.map((check) => (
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
          <div className="report-path">{result.outputPath}</div>
        </section>
      )}

      {notice && !result && (
        <div className="status-bar info">
          <span className="status-dot" />
          <span className="status-text">{notice}</span>
        </div>
      )}

      {failure && (
        <div className="status-bar error">
          <span className="status-dot" />
          <span className="status-text">{failure.message}</span>
        </div>
      )}
    </div>
  )
}

export default App
