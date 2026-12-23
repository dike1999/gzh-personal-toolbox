import './CompareLegend.css'

const LEGEND = [
  { kind: 'removed', label: '缺漏（浅红底）' },
  { kind: 'added', label: '多出（浅绿底）' },
  { kind: 'replace', label: '替换（浅黄底）' },
  { kind: 'space', label: '空格符号（浅蓝底）' },
  { kind: 'checkbox', label: '勾选不符（橙框）' },
  { kind: 'source', label: '原文件标黄' },
]

export default function CompareLegend() {
  return (
    <div className="cmp-legend" aria-label="差异图例">
      {LEGEND.map((item) => (
        <span key={item.kind} className="cmp-legend-item">
          <i className={`cmp-swatch is-${item.kind}`} />
          {item.label}
        </span>
      ))}
    </div>
  )
}
