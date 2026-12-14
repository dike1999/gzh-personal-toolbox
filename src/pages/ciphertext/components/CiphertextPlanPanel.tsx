import type { CiphertextModel } from '../useCiphertext'
import './CiphertextPlanPanel.css'

export default function CiphertextPlanPanel({ model }: { model: CiphertextModel }) {
  const first = model.files[0]
  const analysis = first ? model.analyses[first.path] : undefined
  const recommendation = analysis
    ? analysis.kind === 'ocr'
      ? analysis.standard
        ? 'OCR 标准报告：建议同时遮盖标准要求列和检验结果列，四周留边；检验结果列居中遮三分之二。'
        : 'OCR 非标准报告：建议按页范围遮盖中间三分之二，或拆成左右两条各三分之一。'
      : analysis.standard
        ? '文字版标准报告：建议按列遮盖标准要求列；检验结果列按白名单保留“符合”类结论。'
        : '文字版非标准报告：建议按页范围遮盖三分之二；图表保留表头与说明，图片居中遮盖。'
    : '选择文件后点击“自动识别并预览”，会先判断文字版/OCR 版与标准/非标准。'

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
      <p className="cipher-plan-recommend">{recommendation}</p>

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
        <label className="cipher-check">
          遮盖比例
          <select
            value={String(model.ratio)}
            onChange={(event) => model.setRatio(Number(event.target.value))}
            disabled={model.running || Boolean(analysis?.standard)}
          >
            <option value={String(1 / 3)}>三分之一</option>
            <option value="0.5">二分之一</option>
            <option value="0.6">五分之三（居中）</option>
            <option value={String(2 / 3)}>三分之二</option>
          </select>
        </label>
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
