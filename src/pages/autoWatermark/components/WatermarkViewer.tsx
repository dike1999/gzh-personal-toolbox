import VirtualList from '../../../components/VirtualList'
import PdfStatus from '../../../components/PdfStatus'
import { ChevronDown, ChevronUp, Files, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import PdfQueue from '../../../components/PdfQueue'
import type { AutoWatermarkModel } from '../useAutoWatermark'
import WatermarkDocument from './WatermarkDocument'
import './WatermarkViewer.css'

export default function WatermarkViewer({ model }: { model: AutoWatermarkModel }) {
  const [sleeping, setSleeping] = useState(false)
  const [full, setFull] = useState(false)
  const [open, setOpen] = useState(false)
  const pane = useRef<HTMLElement>(null)
  useEffect(() => {
    let timer: number | undefined
    const observer = new IntersectionObserver(([entry]) => {
      window.clearTimeout(timer)
      if (entry.isIntersecting) setSleeping(false)
      else timer = window.setTimeout(() => setSleeping(true), 60000)
    })
    if (pane.current) observer.observe(pane.current)
    return () => {
      observer.disconnect()
      window.clearTimeout(timer)
    }
  }, [])
  const drawer = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const sync = () => setFull(!!pane.current && document.fullscreenElement === pane.current)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  useEffect(() => {
    setOpen(!!model.result)
  }, [model.result])
  useEffect(() => {
    if (!model.files.length && !model.result) setOpen(false)
  }, [model.files.length, model.result])
  useEffect(() => {
    if (!open) return
    function outside(e: PointerEvent) {
      if (!drawer.current?.contains(e.target as Node)) setOpen(false)
    }
    function close(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  return (
    <section className="wm-preview" ref={pane}>
      {!sleeping && <WatermarkDocument key={model.selectedFile?.path} model={model} full={full}
        toggleFull={() => full ? document.exitFullscreen() : pane.current?.requestFullscreen()} />}
      <div className="wm-foot" ref={drawer}>
        <button className="wm-files" title={model.selectedFile?.name ?? '待处理文件'} aria-expanded={open}
          disabled={!model.files.length && !model.result} onClick={() => setOpen(!open)}>
          <Files size={16} />
          <span className="wm-file-name">{model.selectedFile?.name || '待处理文件'}</span>
          <span>{model.files.length} 个</span>
          {open ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </button>
        {open && <div className="wm-drawer">
          <div className="wm-file-head">
            <span>待处理文件 · {model.files.length}</span>
            <button className="icon-btn" title="收起" onClick={() => setOpen(false)}><X size={16} /></button>
          </div>
          <PdfQueue checked={model.job.checked} setChecked={model.job.setChecked} onRetry={model.retry} files={model.files} selected={model.selectedFile?.path} running={model.running}
            onSelect={path => { model.selectFile(path); setOpen(false) }}
            onRemove={model.removeFiles} results={model.result?.items} />
          {model.result && (
            <div className="wm-result">
              <div className="wm-result-head">
                <span>{model.result.cancelled ? `取消 ${model.result.cancelled}` : '写入完成'}</span>
                {model.result.failed > 0 && <button className="status-link" onClick={model.retry}>重试失败项</button>}
                <span>
                  成功 {model.result.succeeded} / {model.result.total}
                  {model.result.failed > 0 ? ` · 失败 ${model.result.failed}` : ''}
                </span>
              </div>
              <VirtualList className="wm-result-list" items={model.result.items} height={38}>{item => (
                  <li key={item.inputPath} style={{ height: 38 }} className={item.ok ? 'ok' : 'error'}>
                    <span>{item.cancelled ? '−' : item.ok ? '✓' : '×'}</span>
                    <span className="wm-file-name">{item.inputName}</span>
                    <span className="wm-result-detail">
                      {item.ok ? `${item.verifiedPages ? `已核验 ${item.verifiedPages} 页` : `${item.pages} 页`} · ${item.outputPath}` : item.message}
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
                )}</VirtualList>
            </div>
          )}
        </div>}
        <PdfStatus job={model.job} progress={model.progress} resume={model.resume} />
        {model.error && <span className="wm-error" role="alert" title={model.error}>{model.error}</span>}
        {model.running ? <button className="btn-clear" onClick={model.cancel}>取消任务</button> : (
          <button className="btn-primary" onClick={model.run} disabled={!model.targetCount || !model.preview || !!model.job.recovery}>
            {model.job.checked.length ? '勾选打水印' : '开始打水印'}{model.files.length > 1 && `（${model.targetCount}）`}
          </button>
        )}
      </div>
    </section>
  )
}
