import type { RenameTemplate } from '../useAutoRename'

interface RenameSmartPanelProps {
  templates: RenameTemplate[]
}

export default function RenameSmartPanel({ templates }: RenameSmartPanelProps) {
  return (
    <section className="smart-panel">
      <div className="smart-copy">
        <h3>按内容识别并重命名</h3>
        <p>
          读取 PDF 文本层，命中「注册证 / 技术要求 / 技术要求变更对比表」等关键词后，
          用规则生成文件名；也可把识别出的字段（如注册证编号、产品名称）写入文件名。
        </p>
        <ul>
          <li>识别字段：关键词、证号、产品名称、日期</li>
          <li>命名模板：{'{字段}_{日期}.pdf'}</li>
          <li>识别失败的文件保留原名并单独列出</li>
        </ul>
        <p className="smart-note">
          该模式依赖 PDF 文本提取与 OCR，正在接入。当前可先用「规则重命名」完成等价流程。
        </p>
      </div>

      <div className="smart-rules">
        <span className="rule-title">识别模板</span>
        <div className="smart-rule-row">
          <span>文件名包含「技术要求变更对比表」</span>
          <span>→</span>
          <span>技术要求变更对比表</span>
        </div>
        <div className="smart-rule-row">
          <span>文件名包含「注册证」</span>
          <span>→</span>
          <span>license</span>
        </div>
        <p className="smart-hint">
          已保存 {templates.length} 个重命名模板；智能识别会复用同一套模板与预览机制。
        </p>
      </div>
    </section>
  )
}
