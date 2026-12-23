import type { DiffSpan } from '../types'
import './CompareDiffContent.css'

export default function CompareDiffContent({ spans, empty }: { spans: DiffSpan[]; empty: string }) {
  if (!spans.length) return <span className="cmp-empty-value">{empty}</span>
  return (
    <>
      {spans.map((span, index) => {
        if (span.kind === 'equal') return <span key={index}>{span.text}</span>
        if (span.kind === 'removed') {
          return <del key={index} className="cmp-span is-removed">{span.text}</del>
        }
        if (span.kind === 'added') {
          return <ins key={index} className="cmp-span is-added">{span.text}</ins>
        }
        if (span.kind === 'replace') {
          return <mark key={index} className="cmp-span is-replace">{span.text}</mark>
        }
        return (
          <span key={index} className="cmp-span is-space">
            {Array.from(span.text).map((ch, chIndex) =>
              ch === ' ' || ch === '\u3000' ? (
                <span key={chIndex} className="cmp-space-token" title="空格">␣</span>
              ) : (
                <span key={chIndex} className="cmp-space-token">{ch}</span>
              ),
            )}
          </span>
        )
      })}
    </>
  )
}
