import type { CiphertextModel } from '../useCiphertext'
import './CiphertextPlanPanel.css'

export default function CiphertextPlanPanel({ model }: { model: CiphertextModel }) {
  const first = model.files[0]
  const analysis = first ? model.analyses[first.path] : undefined
  const width = first ? model.columnWidths[first.path] : undefined
  const stampPage = first ? model.stampPages[first.path] : 0
  const title = analysis
    ? `${analysis.kind === 'ocr' ? 'OCR 版' : '文字版'}${analysis.standard ? '标准报告' : '非标准报告'}`
    : '尚未识别'
  const standardStrategy = analysis?.standard
    ? `标准要求列：按列识别${width ? `，当前宽度 ${Math.round(width.x1 - width.x0)}pt` : ''}`
    : '标准要求列：未检测到稳定表头'
  const resultStrategy = analysis?.standard
    ? analysis.kind === 'ocr'
      ? '检验结果列：整列居中遮三分之二'
      : '检验结果列：白名单逐格，只保留“符合”类结论'
    : '检验结果列：按比例遮盖'

  return (
    <section className="cipher-plan">
      <div className="cipher-plan-head">
        <span className="cipher-plan-title">识别结果</span>
        {analysis && (
          <span className="cipher-plan-badges">
            <span>{analysis.kind === 'ocr' ? 'OCR 版' : '文字版'}</span>
            <span>{analysis.standard ? '标准报告' : '非标准报告'}</span>
          </span>
        )}
      </div>
      <p className="cipher-plan-recommend">{title}</p>
      <p className="cipher-plan-recommend">
        {standardStrategy}
        <br />
        {resultStrategy}
        <br />
        起始页：{stampPage ? `盖章页（第 ${stampPage} 页）之后` : '自动识别'}
      </p>

      <div className="cipher-plan-grid">
        <label className="cipher-check">
          <input
            type="checkbox"
            checked={model.standardColumn}
            onChange={(event) => model.setStandardColumn(event.target.checked)}
            disabled={model.running}
          />
          标准要求列
        </label>
        <label className="cipher-check">
          <input
            type="checkbox"
            checked={model.resultNumbers}
            onChange={(event) => model.setResultNumbers(event.target.checked)}
            disabled={model.running}
          />
          检验结果列
        </label>
        {!analysis?.standard && (
          <label className="cipher-check">
            遮盖比例
            <select
              value={String(model.ratio)}
              onChange={(event) => model.setRatio(Number(event.target.value))}
              disabled={model.running}
            >
              <option value={String(1 / 3)}>三分之一</option>
              <option value="0.5">二分之一</option>
              <option value="0.6">五分之三（居中）</option>
              <option value={String(2 / 3)}>三分之二</option>
            </select>
          </label>
        )}
        {!analysis?.standard && (
          <label className="cipher-check">
            起始页
            <input
              type="number"
              min="0"
              value={model.startPage || ''}
              onChange={(event) => model.setStartPage(Number(event.target.value))}
              disabled={model.running}
              placeholder="自动"
            />
          </label>
        )}
        <label className="cipher-check">
          结束页
          <input
            type="number"
            min="0"
            value={model.endPage || ''}
            onChange={(event) => model.setEndPage(Number(event.target.value))}
            disabled={model.running}
            placeholder="自动"
          />
        </label>
        <label className="cipher-check">
          输出后缀
          <input
            value={model.outputSuffix}
            onChange={(event) => model.setOutputSuffix(event.target.value)}
            disabled={model.running}
            placeholder="-遮盖版"
          />
        </label>
      </div>
    </section>
  )
}
