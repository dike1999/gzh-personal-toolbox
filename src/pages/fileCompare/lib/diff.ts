import type {
  Box,
  CharBox,
  CheckboxField,
  DiffItem,
  DiffSpan,
  DiffType,
  FieldModel,
  OverlayKind,
  OverlayMark,
  SpanKind,
} from '../types'

interface Op {
  type: 'equal' | 'delete' | 'insert'
  text: string
}

export interface CompareMeta {
  id: string
  page: number
  location: string
  isFilled: boolean
  highlighted: boolean
  hasOcr: boolean
  lowConfidence?: boolean
  matchUncertain?: boolean
  rectA?: Box
  rectB?: Box
  orderY: number
  orderX: number
  valueStartA?: number
  valueStartB?: number
  ignoreSpaces?: boolean
}

const PUNCT_SYMBOL_RE = /[\p{P}\p{S}]/u
const SPACE_RE = /\s/u

function isSpaceChar(ch: string): boolean {
  return SPACE_RE.test(ch)
}

function isSymbolChar(ch: string): boolean {
  return isSpaceChar(ch) || PUNCT_SYMBOL_RE.test(ch)
}

function canonicalText(text: string): string {
  return Array.from(text.normalize('NFKC')).filter((ch) => !isSymbolChar(ch)).join('')
}

function normalizeOcrChar(ch: string): string {
  if (Array.from(ch).length !== 1) return ch
  const normalized = ch.normalize('NFKC')
  return Array.from(normalized).length === 1 ? normalized : ch
}

function isSubstantive(text: string): boolean {
  const trimmed = text.trim()
  return trimmed.length > 0 && trimmed !== '/'
}

function isAllSpace(text: string): boolean {
  return text.length > 0 && Array.from(text).every((ch) => isSpaceChar(ch))
}

function pushOp(ops: Op[], type: Op['type'], text: string): void {
  if (!text) return
  const last = ops[ops.length - 1]
  if (last && last.type === type) last.text += text
  else ops.push({ type, text })
}

function diffMiddle(a: string[], b: string[]): Op[] {
  const n = a.length
  const m = b.length
  if (!n && !m) return []
  if (!n) return [{ type: 'insert', text: b.join('') }]
  if (!m) return [{ type: 'delete', text: a.join('') }]
  if (n * m > 4_000_000) {
    return [
      { type: 'delete', text: a.join('') },
      { type: 'insert', text: b.join('') },
    ]
  }
  const width = m + 1
  const dp = new Uint32Array((n + 1) * width)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) dp[i * width + j] = dp[(i + 1) * width + j + 1] + 1
      else dp[i * width + j] = Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1])
    }
  }
  const ops: Op[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      pushOp(ops, 'equal', a[i])
      i += 1
      j += 1
    } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
      pushOp(ops, 'delete', a[i])
      i += 1
    } else {
      pushOp(ops, 'insert', b[j])
      j += 1
    }
  }
  while (i < n) {
    pushOp(ops, 'delete', a[i])
    i += 1
  }
  while (j < m) {
    pushOp(ops, 'insert', b[j])
    j += 1
  }
  return ops
}

function commonPrefix(a: string[], b: string[], aLength = a.length, bLength = b.length): number {
  const limit = Math.min(aLength, bLength)
  let prefix = 0
  while (prefix < limit && a[prefix] === b[prefix]) prefix += 1
  return prefix
}

function commonSuffix(a: string[], b: string[], aLength = a.length, bLength = b.length): number {
  const limit = Math.min(aLength, bLength)
  let suffix = 0
  while (suffix < limit && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix += 1
  return suffix
}

function diffCharsRaw(aText: string, bText: string): Op[] {
  const a = Array.from(aText)
  const b = Array.from(bText)
  const prefix = commonPrefix(a, b)
  const suffixAfterPrefix = commonSuffix(a, b, a.length - prefix, b.length - prefix)
  const suffixFirst = commonSuffix(a, b)
  const prefixAfterSuffix = commonPrefix(a, b, a.length - suffixFirst, b.length - suffixFirst)
  const prefixCost = a.length + b.length - (prefix + suffixAfterPrefix) * 2
  const suffixCost = a.length + b.length - (prefixAfterSuffix + suffixFirst) * 2
  const useSuffixFirst = suffixCost < prefixCost
  const head = useSuffixFirst ? prefixAfterSuffix : prefix
  const tail = useSuffixFirst ? suffixFirst : suffixAfterPrefix
  const ops: Op[] = []
  if (head > 0) pushOp(ops, 'equal', a.slice(0, head).join(''))
  ops.push(...diffMiddle(a.slice(head, a.length - tail), b.slice(head, b.length - tail)))
  if (tail > 0) pushOp(ops, 'equal', a.slice(a.length - tail).join(''))
  return ops
}

function tokenize(text: string): string[] {
  return text.match(/[\p{Script=Han}]|[A-Za-z0-9]+|\s+|[^\p{Script=Han}A-Za-z0-9\s]/gu) ?? []
}

function diffTokenOps(a: string[], b: string[]): Op[] {
  const n = a.length
  const m = b.length
  if (!n && !m) return []
  if (!n) return [{ type: 'insert', text: b.join('') }]
  if (!m) return [{ type: 'delete', text: a.join('') }]
  if (n * m > 4_000_000) {
    return [
      { type: 'delete', text: a.join('') },
      { type: 'insert', text: b.join('') },
    ]
  }
  const width = m + 1
  const dp = new Uint32Array((n + 1) * width)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) dp[i * width + j] = dp[(i + 1) * width + j + 1] + 1
      else dp[i * width + j] = Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1])
    }
  }
  const ops: Op[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      pushOp(ops, 'equal', a[i])
      i += 1
      j += 1
    } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
      pushOp(ops, 'delete', a[i])
      i += 1
    } else {
      pushOp(ops, 'insert', b[j])
      j += 1
    }
  }
  while (i < n) {
    pushOp(ops, 'delete', a[i])
    i += 1
  }
  while (j < m) {
    pushOp(ops, 'insert', b[j])
    j += 1
  }
  return ops
}

export function diffChars(aText: string, bText: string): Op[] {
  const tokensA = tokenize(aText)
  const tokensB = tokenize(bText)
  if (!tokensA.length || !tokensB.length) return diffCharsRaw(aText, bText)
  const ops: Op[] = []
  let pendingA = ''
  let pendingB = ''
  const flush = () => {
    if (!pendingA && !pendingB) return
    for (const op of diffCharsRaw(pendingA, pendingB)) pushOp(ops, op.type, op.text)
    pendingA = ''
    pendingB = ''
  }
  for (const op of diffTokenOps(tokensA, tokensB)) {
    if (op.type === 'equal') {
      flush()
      pushOp(ops, 'equal', op.text)
    } else if (op.type === 'delete') {
      pendingA += op.text
    } else {
      pendingB += op.text
    }
  }
  flush()
  return ops
}

function appendSpan(spans: DiffSpan[], kind: SpanKind, text: string): void {
  if (!text) return
  const last = spans[spans.length - 1]
  if (last && last.kind === kind) last.text += text
  else spans.push({ kind, text })
}

function mergeBoxes(a: Box, b: Box): Box {
  return {
    x0: Math.min(a.x0, b.x0),
    y0: Math.min(a.y0, b.y0),
    x1: Math.max(a.x1, b.x1),
    y1: Math.max(a.y1, b.y1),
  }
}

function pushMark(marks: OverlayMark[], charBox: CharBox | undefined, kind: OverlayKind): void {
  if (!charBox || charBox.virtual) return
  const last = marks[marks.length - 1]
  if (last && last.kind === kind) {
    const sameLine = Math.abs((last.box.y0 + last.box.y1) / 2 - (charBox.box.y0 + charBox.box.y1) / 2) <= 2.5
    const gap = charBox.box.x0 - last.box.x1
    if (sameLine && gap >= -1.5 && gap <= 4.5) {
      last.box = mergeBoxes(last.box, charBox.box)
      return
    }
  }
  marks.push({ box: { ...charBox.box }, kind })
}

function charsToMarks(chars: CharBox[], kind: OverlayKind): OverlayMark[] {
  const marks: OverlayMark[] = []
  for (const charBox of chars) pushMark(marks, charBox, kind)
  return marks
}

function isSymbolOnlyDiff(aText: string, bText: string, ops: Op[]): boolean {
  if (canonicalText(aText) === canonicalText(bText)) return true
  let changed = false
  for (const op of ops) {
    if (op.type === 'equal') continue
    changed = true
    for (const ch of Array.from(op.text)) {
      if (!isSymbolChar(ch)) return false
    }
  }
  return changed
}

function classifyType(
  aText: string,
  bText: string,
  symbolOnly: boolean,
  valueA?: string,
  valueB?: string,
): DiffType {
  const aHas = isSubstantive(valueA ?? aText)
  const bHas = isSubstantive(valueB ?? bText)
  if (aHas && !bHas) return '漏填'
  if (!aHas && bHas) return '多填'
  if (symbolOnly) return '空格符号不符'
  return '文字不符'
}

function describeReason(
  type: DiffType,
  aText: string,
  bText: string,
  location: string,
  hasOcr: boolean,
  lowConfidence = false,
  matchUncertain = false,
): string {
  let reason: string
  if (type === '漏填') {
    reason = bText.trim() === '/'
      ? "B 处仅填写 '/'，疑似漏填或未抄录"
      : 'B 缺少 A 中的内容，疑似漏填'
  } else if (type === '多填') {
    reason = 'B 多出 A 中不存在的内容，疑似多填或误抄'
  } else if (type === '空格符号不符') {
    const aNoSpace = aText.replace(/\s/gu, '')
    const bNoSpace = bText.replace(/\s/gu, '')
    reason = aNoSpace === bNoSpace
      ? '空格数量或位置不一致'
      : '标点、符号或全角/半角录入不一致'
  } else if (type === '勾选不符') {
    reason = '勾选状态不一致，疑似漏勾或误勾'
  } else {
    const la = Array.from(aText).length
    const lb = Array.from(bText).length
    if (la === lb) reason = '疑似手打错字（字数相同，字符不同）'
    else if (lb < la) reason = 'B 少于 A，疑似漏字或错字'
    else reason = 'B 多于 A，疑似多字或错字'
  }
  if (/校验码|日期/.test(location)) {
    reason += '；若为系统生成/导出字段，请确认是否属预期差异'
  }
  if (hasOcr) {
    reason += '；含图片文字 OCR 识别结果，可能为识别误差，建议对照原图确认'
  }
  if (lowConfidence) reason += '；OCR 置信度偏低，建议优先对照原图复核'
  if (matchUncertain) reason += '；字段候选位置接近，当前匹配关系需人工确认'
  return reason
}

export function compareCharText(
  charsA: CharBox[],
  charsB: CharBox[],
  meta: CompareMeta,
): DiffItem | null {
  const normalizedA = meta.hasOcr
    ? charsA.map((item) => ({ ...item, ch: normalizeOcrChar(item.ch) }))
    : charsA
  const normalizedB = meta.hasOcr
    ? charsB.map((item) => ({ ...item, ch: normalizeOcrChar(item.ch) }))
    : charsB
  const aText = normalizedA.map((item) => item.ch).join('')
  const bText = normalizedB.map((item) => item.ch).join('')
  if (aText === bText) return null
  const ops = diffChars(aText, bText)
  const symbolOnly = isSymbolOnlyDiff(aText, bText, ops)
  const charsOfA = Array.from(aText)
  const charsOfB = Array.from(bText)
  let valueA: string | undefined
  let valueB: string | undefined
  if (meta.valueStartA && meta.valueStartB) {
    const labelA = charsOfA.slice(0, meta.valueStartA).join('').replace(/\s+/g, '')
    const labelB = charsOfB.slice(0, meta.valueStartB).join('').replace(/\s+/g, '')
    if (labelA === labelB) {
      valueA = charsOfA.slice(meta.valueStartA).join('')
      valueB = charsOfB.slice(meta.valueStartB).join('')
    }
  }
  const type = classifyType(aText, bText, symbolOnly, valueA, valueB)
  const aSpans: DiffSpan[] = []
  const bSpans: DiffSpan[] = []
  const marksA: OverlayMark[] = []
  const marksB: OverlayMark[] = []
  let ai = 0
  let bi = 0
  let hasDiff = false
  let touchesValue =
    !meta.valueStartA && !meta.valueStartB
      ? true
      : false
  for (let index = 0; index < ops.length; index++) {
    const op = ops[index]
    const len = Array.from(op.text).length
    if (op.type === 'equal') {
      appendSpan(aSpans, 'equal', op.text)
      appendSpan(bSpans, 'equal', op.text)
      ai += len
      bi += len
      continue
    }
    const next = ops[index + 1]
    if (op.type === 'delete' && next?.type === 'insert') {
      const nextLen = Array.from(next.text).length
      const aPart = normalizedA.slice(ai, ai + len)
      const bPart = normalizedB.slice(bi, bi + nextLen)
      if (meta.ignoreSpaces && isAllSpace(op.text) && isAllSpace(next.text)) {
        appendSpan(aSpans, 'equal', op.text)
        appendSpan(bSpans, 'equal', next.text)
        ai += len
        bi += nextLen
        index += 1
        continue
      }
      const kind: SpanKind = symbolOnly ? 'space' : 'replace'
      const markKind: OverlayKind = symbolOnly ? 'space' : 'replace'
      hasDiff = true
      appendSpan(aSpans, kind, op.text)
      appendSpan(bSpans, kind, next.text)
      for (const item of aPart) pushMark(marksA, item, markKind)
      for (const item of bPart) pushMark(marksB, item, markKind)
      if (meta.valueStartA && ai + len > meta.valueStartA) touchesValue = true
      if (meta.valueStartB && bi + nextLen > meta.valueStartB) touchesValue = true
      ai += len
      bi += nextLen
      index += 1
      continue
    }
    if (op.type === 'insert' && next?.type === 'delete') {
      const nextLen = Array.from(next.text).length
      const aPart = normalizedA.slice(ai, ai + nextLen)
      const bPart = normalizedB.slice(bi, bi + len)
      if (meta.ignoreSpaces && isAllSpace(op.text) && isAllSpace(next.text)) {
        appendSpan(aSpans, 'equal', next.text)
        appendSpan(bSpans, 'equal', op.text)
        ai += nextLen
        bi += len
        index += 1
        continue
      }
      const kind: SpanKind = symbolOnly ? 'space' : 'replace'
      const markKind: OverlayKind = symbolOnly ? 'space' : 'replace'
      hasDiff = true
      appendSpan(aSpans, kind, next.text)
      appendSpan(bSpans, kind, op.text)
      for (const item of aPart) pushMark(marksA, item, markKind)
      for (const item of bPart) pushMark(marksB, item, markKind)
      if (meta.valueStartA && ai + nextLen > meta.valueStartA) touchesValue = true
      if (meta.valueStartB && bi + len > meta.valueStartB) touchesValue = true
      ai += nextLen
      bi += len
      index += 1
      continue
    }
    if (op.type === 'delete') {
      if (meta.ignoreSpaces && isAllSpace(op.text)) {
        appendSpan(aSpans, 'equal', op.text)
        ai += len
        continue
      }
      const kind: SpanKind = symbolOnly ? 'space' : 'removed'
      const markKind: OverlayKind = symbolOnly ? 'space' : 'removed'
      hasDiff = true
      appendSpan(aSpans, kind, op.text)
      for (const item of normalizedA.slice(ai, ai + len)) pushMark(marksA, item, markKind)
      if (meta.valueStartA && ai + len > meta.valueStartA) touchesValue = true
      ai += len
      continue
    }
    const kind: SpanKind = symbolOnly ? 'space' : 'added'
    const markKind: OverlayKind = symbolOnly ? 'space' : 'added'
    if (meta.ignoreSpaces && isAllSpace(op.text)) {
      appendSpan(bSpans, 'equal', op.text)
      bi += len
      continue
    }
    hasDiff = true
    appendSpan(bSpans, kind, op.text)
    for (const item of normalizedB.slice(bi, bi + len)) pushMark(marksB, item, markKind)
    if (meta.valueStartB && bi + len > meta.valueStartB) touchesValue = true
    bi += len
  }
  if (!hasDiff) return null
  const isFilled = meta.isFilled && (touchesValue || type === '漏填' || type === '多填')
  return {
    id: meta.id,
    page: meta.page,
    location: meta.location,
    type,
    isFilled,
    highlighted: meta.highlighted,
    hasOcr: meta.hasOcr,
    lowConfidence: meta.lowConfidence,
    matchUncertain: meta.matchUncertain,
    aText,
    bText,
    aSpans,
    bSpans,
    reason: describeReason(type, aText, bText, meta.location, meta.hasOcr, meta.lowConfidence, meta.matchUncertain),
    rectA: meta.rectA,
    rectB: meta.rectB,
    marksA,
    marksB,
    orderY: meta.orderY,
    orderX: meta.orderX,
  }
}

export function labelDiffItem(
  aLabel: string,
  bLabel: string,
  meta: CompareMeta,
): DiffItem | null {
  if (aLabel === bLabel) return null
  const charsA = Array.from(aLabel).map((ch) => ({ ch, box: meta.rectA ?? { x0: 0, y0: 0, x1: 0, y1: 0 }, virtual: true }))
  const charsB = Array.from(bLabel).map((ch) => ({ ch, box: meta.rectB ?? { x0: 0, y0: 0, x1: 0, y1: 0 }, virtual: true }))
  const item = compareCharText(charsA, charsB, { ...meta, isFilled: false, valueStartA: 0, valueStartB: 0 })
  if (!item) return null
  return { ...item, isFilled: false, marksA: [], marksB: [] }
}

export function missingFieldItem(
  field: FieldModel,
  side: 'A' | 'B',
  meta: Omit<CompareMeta, 'valueStartA' | 'valueStartB' | 'rectA' | 'rectB' | 'isFilled'>,
): DiffItem {
  const text = field.text
  const chars = field.chars
  const spans: DiffSpan[] = [{ kind: side === 'A' ? 'removed' : 'added', text }]
  const marks = charsToMarks(chars, side === 'A' ? 'removed' : 'added')
  const type: DiffType = side === 'A' ? '漏填' : '多填'
  return {
    id: meta.id,
    page: meta.page,
    location: meta.location,
    type,
    isFilled: field.role === 'value',
    highlighted: meta.highlighted,
    hasOcr: meta.hasOcr,
    lowConfidence: meta.lowConfidence,
    matchUncertain: meta.matchUncertain,
    aText: side === 'A' ? text : '',
    bText: side === 'A' ? '' : text,
    aSpans: side === 'A' ? spans : [],
    bSpans: side === 'B' ? spans : [],
    reason: describeReason(type, side === 'A' ? text : '', side === 'B' ? text : '', meta.location, meta.hasOcr, meta.lowConfidence, meta.matchUncertain),
    rectA: side === 'A' ? field.box : undefined,
    rectB: side === 'B' ? field.box : undefined,
    marksA: side === 'A' ? marks : [],
    marksB: side === 'B' ? marks : [],
    orderY: meta.orderY,
    orderX: meta.orderX,
  }
}

export function checkboxDiffItem(
  a: Pick<CheckboxField, 'box' | 'checked'> | undefined,
  b: Pick<CheckboxField, 'box' | 'checked'> | undefined,
  meta: CompareMeta,
): DiffItem {
  const textA = a ? (a.checked ? '☑ 已勾选' : '☐ 未勾选') : '（无对应勾选框）'
  const textB = b ? (b.checked ? '☑ 已勾选' : '☐ 未勾选') : '（无对应勾选框）'
  const stateA = a ? (a.checked ? '已勾选' : '未勾选') : '无对应勾选框'
  const stateB = b ? (b.checked ? '已勾选' : '未勾选') : '无对应勾选框'
  return {
    id: meta.id,
    page: meta.page,
    location: meta.location,
    type: '勾选不符',
    isFilled: meta.isFilled,
    highlighted: meta.highlighted,
    hasOcr: meta.hasOcr,
    lowConfidence: meta.lowConfidence,
    matchUncertain: meta.matchUncertain || !a || !b,
    aText: textA,
    bText: textB,
    aSpans: [{ kind: 'replace', text: textA }],
    bSpans: [{ kind: 'replace', text: textB }],
    reason:
      (a && b ? `勾选状态不一致：A ${stateA}，B ${stateB}`
        : `仅一侧找到勾选框：A ${stateA}，B ${stateB}；请对照原图复核`) +
      (meta.hasOcr ? '；含图片文字 OCR 识别结果，可能为识别误差，建议对照原图确认' : '') +
      (meta.lowConfidence ? '；OCR 置信度偏低，建议优先对照原图复核' : ''),
    rectA: a?.box,
    rectB: b?.box,
    marksA: a ? [{ box: a.box, kind: 'checkbox' }] : [],
    marksB: b ? [{ box: b.box, kind: 'checkbox' }] : [],
    orderY: meta.orderY,
    orderX: meta.orderX,
  }
}

export function boxOverlapsAny(box: Box, others: Box[]): boolean {
  const area = Math.max(0, box.x1 - box.x0) * Math.max(0, box.y1 - box.y0)
  if (area <= 0) return false
  return others.some((other) => {
    const w = Math.max(0, Math.min(box.x1, other.x1) - Math.max(box.x0, other.x0))
    const h = Math.max(0, Math.min(box.y1, other.y1) - Math.max(box.y0, other.y0))
    return (w * h) / area > 0.25
  })
}
