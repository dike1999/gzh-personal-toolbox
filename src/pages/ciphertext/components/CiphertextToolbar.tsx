import type { CiphertextModel } from '../useCiphertext'
import './CiphertextToolbar.css'

export default function CiphertextToolbar({ model }: { model: CiphertextModel }) {
  return (
    <header className="cipher-header">
      <div className="cipher-banner">
        本地识别并遮盖检验报告中的「标准要求」整列与「检验结果」数字，原文件保持不动
      </div>
      <div className="cipher-actions">
        <button className="cipher-btn" onClick={model.pickFiles} disabled={model.running}>
          选择文件
        </button>
        <button className="cipher-btn" onClick={model.pickFolder} disabled={model.running}>
          选择文件夹
        </button>
        <button className="cipher-btn" onClick={model.clear} disabled={model.running || !model.files.length}>
          清空
        </button>
        <label className="cipher-check">
          <input
            type="checkbox"
            checked={model.standardColumn}
            onChange={(event) => model.setStandardColumn(event.target.checked)}
            disabled={model.running}
          />
          遮盖标准要求整列
        </label>
        <label className="cipher-check">
          <input
            type="checkbox"
            checked={model.resultNumbers}
            onChange={(event) => model.setResultNumbers(event.target.checked)}
            disabled={model.running}
          />
          遮盖检验结果数字
        </label>
        <label className="cipher-check">
          <input
            type="checkbox"
            checked={model.ocr}
            onChange={(event) => model.setOcr(event.target.checked)}
            disabled={model.running}
          />
          扫描页启用 OCR
        </label>
        <button
          className="cipher-btn cipher-btn-primary"
          onClick={model.run}
          disabled={model.running || !model.files.length}
        >
          {model.running ? '处理中…' : '开始处理'}
        </button>
      </div>
      {model.progress && <div className="cipher-progress">{model.progress}</div>}
    </header>
  )
}
