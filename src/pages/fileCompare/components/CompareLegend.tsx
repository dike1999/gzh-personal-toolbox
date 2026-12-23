import './CompareLegend.css'

const LEGEND = [
  { kind: 'removed', label: '缺漏（红/删除线）' },
  { kind: 'added', label: '多出（绿/下划线）' },
  { kind: 'replace', label: '替换（黄底）' },
  { kind: 'space', label: '空格符号（蓝底）' },
  { kind: 'checkbox', label: '勾选不符（橙底）' },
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
