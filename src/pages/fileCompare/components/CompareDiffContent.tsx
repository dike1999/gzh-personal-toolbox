import type { ReactNode } from 'react'
import type { DiffSpan, SpanKind } from '../types'
import './CompareDiffContent.css'

type PairKind = SpanKind | 'placeholder'

interface DiffPart {
  kind: PairKind
  text: string
}

interface DiffPair {
  a: DiffPart
  b: DiffPart
  align: boolean
}

interface SpanCursor {
  spans: Array<{ kind: SpanKind; chars: string[] }>
  index: number
  offset: number
}

function createCursor(spans: DiffSpan[]): SpanCursor {
  return {
    spans: spans.map((span) => ({ kind: span.kind, chars: Array.from(span.text) })),
    index: 0,
    offset: 0,
  }
}

function cursorDone(cursor: SpanCursor): boolean {
  return cursor.index >= cursor.spans.length
}

function cursorRest(cursor: SpanCursor): string[] {
  const span = cursor.spans[cursor.index]
  return span ? span.chars.slice(cursor.offset) : []
}

function advanceCursor(cursor: SpanCursor, count: number): void {
  let remaining = count
  while (remaining > 0 && cursor.index < cursor.spans.length) {
    const span = cursor.spans[cursor.index]
    const left = span.chars.length - cursor.offset
    if (left <= 0) {
      cursor.index += 1
      cursor.offset = 0
    } else if (remaining >= left) {
      remaining -= left
      cursor.index += 1
      cursor.offset = 0
    } else {
      cursor.offset += remaining
      remaining = 0
    }
  }
}

function takeCursorSpan(cursor: SpanCursor): DiffPart {
  const span = cursor.spans[cursor.index]
  const text = span.chars.slice(cursor.offset).join('')
  cursor.index += 1
  cursor.offset = 0
  return { kind: span.kind, text }
}

function commonPrefixLength(a: string[], b: string[]): number {
  const limit = Math.min(a.length, b.length)
  let count = 0
  while (count < limit && a[count] === b[count]) count += 1
  return count
}

function shouldAlignPair(aText: string, bText: string): boolean {
  const aLength = Array.from(aText).length
  const bLength = Array.from(bText).length
  return Math.abs(aLength - bLength) <= 1
}

function buildPairs(aSpans: DiffSpan[], bSpans: DiffSpan[]): DiffPair[] {
  const pairs: DiffPair[] = []
  const a = createCursor(aSpans)
  const b = createCursor(bSpans)

  while (!cursorDone(a) || !cursorDone(b)) {
    if (cursorDone(a)) {
      const part = takeCursorSpan(b)
      pairs.push({
        a: { kind: 'placeholder', text: part.text },
        b: part,
        align: false,
      })
      continue
    }
    if (cursorDone(b)) {
      const part = takeCursorSpan(a)
      pairs.push({
        a: part,
        b: { kind: 'placeholder', text: part.text },
        align: false,
      })
      continue
    }

    const aSpan = a.spans[a.index]
    const bSpan = b.spans[b.index]

    if (aSpan.kind === 'equal' && bSpan.kind === 'equal') {
      const aRest = cursorRest(a)
      const bRest = cursorRest(b)
      const common = commonPrefixLength(aRest, bRest)
      if (common > 0) {
        const text = aRest.slice(0, common).join('')
        pairs.push({
          a: { kind: 'equal', text },
          b: { kind: 'equal', text },
          align: false,
        })
        advanceCursor(a, common)
        advanceCursor(b, common)
        continue
      }
      const aPart = takeCursorSpan(a)
      const bPart = takeCursorSpan(b)
      pairs.push({ a: aPart, b: bPart, align: aPart.text !== bPart.text })
      continue
    }

    if (aSpan.kind === 'equal') {
      const bPart = takeCursorSpan(b)
      pairs.push({
        a: { kind: 'placeholder', text: bPart.text },
        b: bPart,
        align: false,
      })
      continue
    }

    if (bSpan.kind === 'equal') {
      const aPart = takeCursorSpan(a)
      pairs.push({
        a: aPart,
        b: { kind: 'placeholder', text: aPart.text },
        align: false,
      })
      continue
    }

    const aPart = takeCursorSpan(a)
    const bPart = takeCursorSpan(b)
    pairs.push({
      a: aPart,
      b: bPart,
      align: shouldAlignPair(aPart.text, bPart.text),
    })
  }

  return pairs
}

function renderSpaceText(text: string): ReactNode {
  return Array.from(text).map((ch, index) =>
    ch === ' ' || ch === '\u3000' ? (
      <span key={index} className="cmp-space-token" title="空格">␣</span>
    ) : (
      <span key={index} className="cmp-space-token">{ch}</span>
    ),
  )
}

function renderPart(part: DiffPart, key: string): ReactNode {
  if (part.kind === 'equal') return <span key={key}>{part.text}</span>
  if (part.kind === 'placeholder') {
    return (
      <span key={key} className="cmp-span is-placeholder" aria-hidden="true">
        {part.text}
      </span>
    )
  }
  if (part.kind === 'removed') {
    return <del key={key} className="cmp-span is-removed">{part.text}</del>
  }
  if (part.kind === 'added') {
    return <ins key={key} className="cmp-span is-added">{part.text}</ins>
  }
  if (part.kind === 'replace') {
    return <mark key={key} className="cmp-span is-replace">{part.text}</mark>
  }
  return (
    <span key={key} className="cmp-span is-space">
      {renderSpaceText(part.text)}
    </span>
  )
}

function renderAlignedPart(visible: DiffPart, ghost: DiffPart, key: string): ReactNode {
  return (
    <span key={key} className="cmp-pair-align">
      <span className="cmp-pair-layer">{renderPart(visible, `${key}-visible`)}</span>
      <span className="cmp-pair-layer cmp-pair-ghost" aria-hidden="true">
        {renderPart(ghost, `${key}-ghost`)}
      </span>
    </span>
  )
}

export default function CompareDiffContent({
  aSpans,
  bSpans,
  empty,
}: {
  aSpans: DiffSpan[]
  bSpans: DiffSpan[]
  empty: string
}) {
  const pairs = buildPairs(aSpans, bSpans)
  const aEmpty = aSpans.length === 0
  const bEmpty = bSpans.length === 0
  const aNodes = pairs.map((pair, index) =>
    pair.align
      ? renderAlignedPart(pair.a, pair.b, `a-${index}`)
      : renderPart(pair.a, `a-${index}`),
  )
  const bNodes = pairs.map((pair, index) =>
    pair.align
      ? renderAlignedPart(pair.b, pair.a, `b-${index}`)
      : renderPart(pair.b, `b-${index}`),
  )

  return (
    <div className="cmp-ab-content" aria-label="A/B 内容对比">
      <div className="cmp-ab-line">
        <span className="cmp-ab-tag is-a">A</span>
        <div className="cmp-cell-text">
          {aEmpty ? <span className="cmp-empty-value">{empty}</span> : aNodes}
        </div>
      </div>
      <div className="cmp-ab-line">
        <span className="cmp-ab-tag is-b">B</span>
        <div className="cmp-cell-text">
          {bEmpty ? <span className="cmp-empty-value">{empty}</span> : bNodes}
        </div>
      </div>
    </div>
  )
}
