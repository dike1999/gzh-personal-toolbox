import type { CiphertextPreview as PreviewItem } from '../../../shared/types'
import './CiphertextPreview.css'

interface PreviewProps {
  items: PreviewItem[]
  overrides: Record<string, boolean>
  onToggleKeep: (filePath: string, page: number) => void
  templatePages: Record<string, number>
  onSetTemplate: (filePath: string, page: number) => void
}

export default function CiphertextPreview({
  items,
  overrides,
  onToggleKeep,
  templatePages,
  onSetTemplate,
}: PreviewProps) {
  if (!items.length) return null
  return (
    <section className="cipher-preview">
      <div className="cipher-preview-head">
        <span>遮盖预览</span>
        <span className="cipher-preview-hint">蓝色区域为计划遮盖范围，确认后再开始处理</span>
      </div>
      {items.map((item) => (
        <div key={item.filePath} className="cipher-preview-file">
          <span className="cipher-preview-name" title={item.filePath}>
            {item.filePath.split(/[\\/]/).pop()}
          </span>
          <div className="cipher-preview-grid">
            {item.pages.map((page) => (
              <figure key={page.page} className="cipher-preview-page">
                <img src={page.dataUrl} alt={`第 ${page.page} 页预览`} />
                <figcaption>第 {page.page} 页</figcaption>
                <label className="cipher-preview-template">
                  <input
                    type="radio"
                    name={`template-${item.filePath}`}
                    checked={templatePages[item.filePath] === page.page}
                    onChange={() => onSetTemplate(item.filePath, page.page)}
                  />
                  设为模板
                </label>
                <button
                  className="cipher-link"
                  onClick={() => onToggleKeep(item.filePath, page.page)}
                >
                  {overrides[`${item.filePath}:${page.page}`] ? '恢复自动' : '保留此页'}
                </button>
              </figure>
            ))}
          </div>
        </div>
      ))}
    </section>
  )
}
