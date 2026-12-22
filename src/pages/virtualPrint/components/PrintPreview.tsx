import { useEffect, useRef, useState } from 'react'
import PdfQueue from '../../../components/PdfQueue'
import { Columns2, ChevronLeft, ChevronRight, FilePlus2, FileText, FolderOpen, Trash2, Maximize2, Minimize2 } from 'lucide-react'
import { formatSize } from '../../../lib/format'
import type { VirtualPrintModel } from '../useVirtualPrint'
import './PrintPreview.css'

export default function PrintPreview({ vm }: { vm: VirtualPrintModel }) {
  const { previewFile, files, pageCount, running } = vm
  const preview = useRef<HTMLElement>(null)
  const [compare, setCompare] = useState(false)
  const [full, setFull] = useState(false)
  useEffect(() => {
    const sync = () => setFull(!!preview.current && document.fullscreenElement === preview.current)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  const item = vm.batch?.items.find(i => i.inputPath === previewFile?.path && i.ok)
  const output = item?.outputPath
  const original = output === previewFile?.path ? item?.backupPath : previewFile?.path
  const index = files.findIndex(file => file.path === previewFile?.path)
  const actions = (
    <div className="vp-import">
      <button onClick={vm.handlePickFiles} disabled={running} title="选择一个或多个 PDF">
        <FilePlus2 size={17} />{previewFile ? '追加文件' : '选择 PDF'}
      </button>
      <button onClick={vm.handlePickFolder} disabled={running} title="包含所有子文件夹中的 PDF">
        <FolderOpen size={17} />选择文件夹
      </button>
    </div>
  )
  if (!previewFile) {
    return (
      <section className="vp-empty" aria-label="导入文件">
        <div className="vp-paperwork" aria-hidden="true">
          <div className="vp-sheet"><b>PDF</b><i /><i /><i /></div>
          <div className="vp-tray"><span /></div>
          <div className="vp-slip"><i /><i /></div>
        </div>
        <h2>添加待打印的 PDF</h2>
        {actions}
      </section>
    )
  }

  return (
    <section ref={preview} className="vp-preview" aria-label="文档预览">
      <div className="vp-document">
        <FileText size={16} />
        <strong title={previewFile.path}>{previewFile.name}</strong>
        {pageCount && <span>{pageCount} 页</span>}
        <button title="上一个文件" aria-label="上一个文件" disabled={index <= 0}
          onClick={() => vm.setSelectedPath(files[index - 1].path)}><ChevronLeft size={17} /></button>
        <span>{index + 1} / {files.length}</span>
        <button title="下一个文件" aria-label="下一个文件" disabled={index >= files.length - 1}
          onClick={() => vm.setSelectedPath(files[index + 1].path)}><ChevronRight size={17} /></button>
        {output && original && <button title="对比原件与输出" aria-pressed={compare}
          onClick={() => setCompare(!compare)}><Columns2 size={16} /></button>}
        <button title={full ? '退出全屏' : '全屏预览'}
          onClick={() => full ? document.exitFullscreen() : preview.current?.requestFullscreen()}>
          {full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
      </div>
      {compare && output && original ? (
        <div className="vp-compare">
          {[original, output].map((file, i) => (
            <section key={file}>
              <small>{i === 0 ? '原件' : '输出'}</small>
              <iframe title={i === 0 ? '原件' : '输出'} className="pdf-frame"
                src={`pdfview://local/?path=${encodeURIComponent(file)}`} />
            </section>
          ))}
        </div>
      ) : <iframe key={previewFile.path + (output ?? '')} title={previewFile.name} className="pdf-frame"
        src={`pdfview://local/?path=${encodeURIComponent(previewFile.path)}`} />}
      {!full && <div className="vp-queue">
        <div className="vp-queue-head">
          <strong title={vm.folderPath || undefined}>队列 · {files.length} 份</strong>
          <span>{formatSize(vm.totalBytes)}</span>
          {actions}
          <button aria-label="清空队列" title="清空队列" onClick={vm.handleClear} disabled={running}>
            <Trash2 size={16} />
          </button>
        </div>
        <PdfQueue checked={vm.job.checked} setChecked={vm.job.setChecked} onRetry={vm.retry} files={files} selected={previewFile.path} running={running}
          results={vm.batch?.items} onSelect={vm.setSelectedPath} onRemove={vm.removeFiles} />
      </div>}
    </section>
  )
}
