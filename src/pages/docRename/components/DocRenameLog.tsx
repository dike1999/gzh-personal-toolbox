import { useEffect, useRef } from 'react'
import './DocRenameLog.css'

interface LogProps {
  logs: string[]
  folderPath: string
  lastReport: string
  error: string
  onShowReport: () => void
}

export default function DocRenameLog({ logs, folderPath, lastReport, error, onShowReport }: LogProps) {
  const areaRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const area = areaRef.current
    if (area) area.scrollTop = area.scrollHeight
  }, [logs])

  return (
    <footer className="doc-log-foot">
      <div className="doc-log-bar">
        <span className="doc-log-path" title={folderPath}>
          {folderPath ? `当前文件夹: ${folderPath}` : '未选择文件夹'}
        </span>
        {error && <span className="doc-log-error">{error}</span>}
        {lastReport && (
          <button className="doc-log-link" onClick={onShowReport}>
            在文件夹中显示报告
          </button>
        )}
      </div>
      <div className="doc-log-area" ref={areaRef}>
        {logs.length === 0 ? (
          <span className="doc-log-empty">处理日志会显示在这里</span>
        ) : (
          logs.map((line, index) => (
            <div key={`${index}-${line}`} className="doc-log-line">
              {line || '\u00a0'}
            </div>
          ))
        )}
      </div>
    </footer>
  )
}
