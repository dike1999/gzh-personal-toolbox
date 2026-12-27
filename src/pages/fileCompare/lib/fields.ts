import type {
  Box,
  CharBox,
  CheckboxField,
  FieldModel,
  PageData,
  PageFields,
  TextRun,
} from '../types'

interface Segment {
  runs: TextRun[]
  text: string
  chars: CharBox[]
  box: Box
  hasOcr: boolean
  ocrScore: number
}

interface Block {
  segments: Segment[]
  text: string
  chars: CharBox[]
  box: Box
  hasOcr: boolean
  ocrScore: number
}

interface LabeledField {
  label: string
  labelBox: Box
  labelRun: TextRun
  valueRun: TextRun
}

const MARKER_RE = /^\d+[.、]?$/
const NEW_ITEM_RE = /^(?:\d+[.、]\s*|[（(][一二三四五六七八九十]+[）)]|[一二三四五六七八九十]+、|[A-Za-z][.、]\s*)/
const GENERIC_LABELS = new Set(['中文', '原文', '英文', '名称', '住所', '联系人', '电话', '传真', '邮箱', '邮编', '手机号'])
const FIXED_HEADINGS = new Set(['应附资料', '其他需要说明的问题', '保证书', '填表说明'])
const OPTION_WORDS = /^(?:是|否|适用|不适用)$/

function trimText(text: string): string {
  return text.replace(/^[\s\u3000]+|[\s\u3000]+$/g, '')
}

function charWeight(ch: string): number {
  if (!ch) return 0.5
  if (ch === ' ') return 0.34
  if (/[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch)) return 1
  if (/[A-Za-z0-9]/.test(ch)) return 0.56
  if (/[.,:;!?'"()\-/\\]/.test(ch)) return 0.36
  return 0.62
}

export function runChars(run: TextRun): CharBox[] {
  const chars = Array.from(run.text)
  const weights = chars.map(charWeight)
  const total = weights.reduce((sum, value) => sum + value, 0) || 1
  const width = Math.max(0.5, run.box.x1 - run.box.x0)
  const boxes: CharBox[] = []
  let cursor = 0
  for (let i = 0; i < chars.length; i++) {
    const start = run.box.x0 + (cursor / total) * width
    cursor += weights[i]
    const end = run.box.x0 + (cursor / total) * width
    boxes.push({ ch: chars[i], box: { x0: start, y0: run.box.y0, x1: end, y1: run.box.y1 } })
  }
  return boxes
}

function unionBox(a: Box, b: Box): Box {
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }
}

function boxCenterY(box: Box): number {
  return (box.y0 + box.y1) / 2
}

function boxHeight(box: Box): number {
  return Math.max(1, box.y1 - box.y0)
}

function overlapX(a: Box, b: Box): number {
  return Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0))
}

function overlapY(a: Box, b: Box): number {
  return Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))
}

function isShortLabel(text: string): boolean {
  const trimmed = trimText(text)
  if (!trimmed) return false
  if (Array.from(trimmed).length > 18) return false
  if (/[。；，,;!?！？]/.test(trimmed)) return false
  return true
}

function isMarker(text: string): boolean {
  return MARKER_RE.test(trimText(text))
}

function isColonLabel(text: string): boolean {
  const trimmed = trimText(text)
  return /^[^：:]{1,24}[：:]\s*$/.test(trimmed)
}

function startsInlineLabel(text: string): boolean {
  const trimmed = trimText(text)
  const index = trimmed.search(/[：:]/)
  return index > 0 && index <= 20 && /\S/.test(trimmed.slice(index + 1))
}

function colonLabelText(text: string): string {
  return trimText(text).replace(/[：:]\s*$/, '').trim()
}

function inlineColonInfo(chars: CharBox[]): { label: string; valueStart: number } | null {
  const text = chars.map((item) => item.ch).join('')
  const colonIndex = text.search(/[：:]/)
  if (colonIndex <= 0) return null
  const labelText = trimText(text.slice(0, colonIndex))
  if (!labelText || Array.from(labelText).length > 20) return null
  if (/[。；，,;!?！？]/.test(labelText)) return null
  let start = colonIndex + 1
  while (start < chars.length && /\s/.test(chars[start].ch)) start += 1
  if (start >= chars.length) return null
  return { label: labelText, valueStart: start }
}

function isDataLike(text: string): boolean {
  return /[0-9A-Za-z]/.test(text) || Array.from(trimText(text)).length >= 8
}

function isBelowLineValue(text: string): boolean {
  const trimmed = trimText(text)
  if (!trimmed || /[。；，,;]/.test(trimmed)) return false
  return Array.from(trimmed).length <= 32
}

function pairColonLabels(runs: TextRun[]): { pairs: LabeledField[]; consumed: Set<string> } {
  const pairs: LabeledField[] = []
  const consumed = new Set<string>()
  const labels = runs.filter((run) => isColonLabel(run.text) && !consumed.has(run.id))
  labels.sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0)
  for (const labelRun of labels) {
    if (consumed.has(labelRun.id)) continue
    const label = colonLabelText(labelRun.text)
    if (!label) continue
    let best: TextRun | null = null
    let bestScore = Number.POSITIVE_INFINITY
    for (const run of runs) {
      if (run.id === labelRun.id || consumed.has(run.id) || isColonLabel(run.text)) continue
      if (OPTION_WORDS.test(trimText(run.text))) continue
      const dy = Math.abs(boxCenterY(run.box) - boxCenterY(labelRun.box))
      const gap = run.box.x0 - labelRun.box.x1
      if (dy <= Math.max(6, boxHeight(labelRun.box) * 0.8) && gap >= -2 && gap <= 120) {
        const score = gap + dy * 4
        if (score < bestScore) {
          best = run
          bestScore = score
        }
      }
    }
    if (!best && Array.from(label).length <= 10) {
      for (const run of runs) {
        if (run.id === labelRun.id || consumed.has(run.id) || isColonLabel(run.text)) continue
        if (/[：:]/.test(run.text)) continue
        if (!isDataLike(run.text)) continue
        if (!isBelowLineValue(run.text)) continue
        const below = run.box.y0 - labelRun.box.y1
        const dx = run.box.x0 - labelRun.box.x0
        if (below >= -2 && below <= 35 && dx >= 0 && dx <= 120) {
          const score = below + dx * 0.25
          if (score < bestScore) {
            best = run
            bestScore = score
          }
        }
      }
    }
    if (!best) continue
    consumed.add(labelRun.id)
    consumed.add(best.id)
    pairs.push({ label, labelBox: labelRun.box, labelRun, valueRun: best })
  }
  return { pairs, consumed }
}

const FILENAME_RE = /\.(?:docx?|xlsx?|pdf|pptx?|txt|zip|rar|7z|png|jpe?g)\b/i

function isFilenameLike(text: string): boolean {
  return FILENAME_RE.test(text)
}

function spaceCharBetween(left: Box, right: Box): CharBox {
  const top = Math.min(left.y0, right.y0)
  const bottom = Math.max(left.y1, right.y1)
  const x0 = Math.min(left.x1, right.x0)
  return {
    ch: ' ',
    box: { x0, y0: top, x1: x0 + 0.4, y1: bottom },
  }
}

function needsSpaceBetween(left: string, right: string, gap: number, lineHeight: number): boolean {
  if (!left || !right) return false
  if (/\s$/u.test(left) || /^\s/u.test(right)) return false
  const last = Array.from(left).pop() ?? ''
  const first = Array.from(right)[0] ?? ''
  if (/^[，。；：！？、,.!?;:）)\]】》]/u.test(first)) return false
  if (last === '（' || last === '(' || last === '[' || last === '【' || last === '《') return false
  if (/,/.test(last) && /[A-Za-z0-9]/.test(first)) return true
  if (gap > lineHeight * 0.25) {
    if (/\p{Script=Han}/u.test(last) && /\p{Script=Han}/u.test(first)) return false
    return true
  }
  return false
}

function needsSpaceBetweenLines(left: string, right: string): boolean {
  if (!left || !right) return false
  if (/\s$/u.test(left) || /^\s/u.test(right)) return false
  const last = Array.from(left).pop() ?? ''
  const first = Array.from(right)[0] ?? ''
  return /\p{Script=Han}/u.test(last) && /^[A-Za-z]/.test(first)
}

function sameOcrGroup(left: Segment, right: Segment): boolean {
  const groups = new Set(
    left.runs.filter((run) => run.source === 'ocr' && run.group).map((run) => run.group),
  )
  if (!groups.size) return false
  return right.runs.some((run) => run.source === 'ocr' && run.group && groups.has(run.group))
}

function buildSegments(runs: TextRun[]): Segment[] {
  const segments: Segment[] = []
  const sorted = runs.slice().sort((a, b) => boxCenterY(a.box) - boxCenterY(b.box) || a.box.x0 - b.box.x0)
  for (const run of sorted) {
    let target: Segment | null = null
    let bestGap = Number.POSITIVE_INFINITY
    let duplicate = false
    for (const segment of segments) {
      const last = segment.runs[segment.runs.length - 1]
      const minH = Math.min(boxHeight(last.box), boxHeight(run.box))
      if (overlapY(last.box, run.box) < minH * 0.55) continue
      const gap = run.box.x0 - last.box.x1
      const bothOcr = last.source === 'ocr' && run.source === 'ocr'
      const sameGroup = Boolean(last.group && run.group && last.group === run.group)
      const minGap = bothOcr && sameGroup ? -Math.max(3, minH * 0.65) : -2
      let maxGap = Math.max(2.5, minH * 0.45)
      if (isFilenameLike(last.text) || isFilenameLike(run.text)) {
        maxGap = Math.max(maxGap, minH * 1.25)
      }
      if (gap < minGap || gap > maxGap) continue
      if (bothOcr && sameGroup) {
        const width = Math.min(last.box.x1 - last.box.x0, run.box.x1 - run.box.x0)
        const overlap = Math.min(last.box.x1, run.box.x1) - Math.max(last.box.x0, run.box.x0)
        if (width > 0 && overlap / width > 0.7 && (last.text.includes(run.text) || run.text.includes(last.text))) {
          duplicate = true
          break
        }
      }
      if (gap < bestGap) {
        bestGap = gap
        target = segment
      }
    }
    if (duplicate) continue
    if (target) {
      const lastRun = target.runs[target.runs.length - 1]
      const minH = Math.min(boxHeight(lastRun.box), boxHeight(run.box))
      const gap = run.box.x0 - lastRun.box.x1
      const withSpace = needsSpaceBetween(target.text, run.text, gap, minH)
      target.runs.push(run)
      target.text += withSpace ? ` ${run.text}` : run.text
      if (withSpace) target.chars.push(spaceCharBetween(lastRun.box, run.box))
      target.chars.push(...runChars(run))
      target.box = unionBox(target.box, run.box)
      target.hasOcr = target.hasOcr || run.source === 'ocr'
      target.ocrScore = Math.min(target.ocrScore, run.source === 'ocr' ? run.score : 1)
    } else {
      segments.push({
        runs: [run],
        text: run.text,
        chars: runChars(run),
        box: { ...run.box },
        hasOcr: run.source === 'ocr',
        ocrScore: run.source === 'ocr' ? run.score : 1,
      })
    }
  }
  return segments
}

function hasLineBarrier(
  page: PageData,
  upper: Box,
  lower: Box,
): boolean {
  const x0 = Math.min(upper.x0, lower.x0)
  const x1 = Math.max(upper.x1, lower.x1)
  const width = Math.max(1, x1 - x0)
  const top = upper.y1 - 1
  const bottom = lower.y0 + 1
  if (bottom < top) return false
  return page.hLines.some((line) => {
    if (line.y < top || line.y > bottom) return false
    const overlap = Math.min(line.x1, x1) - Math.max(line.x0, x0)
    return overlap > width * 0.2
  })
}

function buildBlocks(page: PageData, segments: Segment[]): Block[] {
  const blocks: Block[] = []
  const sorted = segments.slice().sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0)
  const markerSegments = sorted.filter((segment) => isMarker(segment.text))
  for (const segment of sorted) {
    let target: Block | null = null
    const segHeight = boxHeight(segment.box)
    const startsWithMarker = markerSegments.some(
      (marker) =>
        marker !== segment &&
        overlapY(marker.box, segment.box) > boxHeight(marker.box) * 0.55 &&
        marker.box.x1 <= segment.box.x0 + 2,
    )
    if (!startsWithMarker) {
      for (const block of blocks) {
        const last = block.segments[block.segments.length - 1]
        const lastHeight = boxHeight(last.box)
        const gap = segment.box.y0 - last.box.y1
        const lineHeight = Math.min(lastHeight, segHeight)
        if (gap < -3 || gap > Math.max(5, lineHeight)) continue
        const minWidth = Math.min(last.box.x1 - last.box.x0, segment.box.x1 - segment.box.x0)
        const overlap = overlapX(last.box, segment.box)
        const hangingIndent = last.box.x0 - segment.box.x0
        const aligned =
          overlap >= minWidth * 0.5 ||
          Math.abs(segment.box.x0 - last.box.x0) <= Math.max(6, lineHeight * 0.8) ||
          (hangingIndent > 0 && hangingIndent <= Math.max(24, boxHeight(last.box) * 3) && overlap > 0)
        if (!aligned) continue
        if (segment.box.x0 > last.box.x0 + 12) continue
        if (hasLineBarrier(page, last.box, segment.box)) continue
        if (NEW_ITEM_RE.test(trimText(segment.text))) continue
        const formLike = page.checkboxes.length >= 3 || page.hLines.length >= 3
        if (startsInlineLabel(segment.text) && (formLike || Array.from(trimText(segment.text)).length <= 30)) {
          continue
        }
        if (FIXED_HEADINGS.has(trimText(last.text))) continue
        if (/[：:]\s*$/.test(trimText(last.text))) continue
        const sameGroup = sameOcrGroup(last, segment)
        if (!sameGroup && isShortLabel(last.text) && isShortLabel(segment.text)) continue
        if (gap < 0 && overlapY(last.box, segment.box) > 0) continue
        target = block
        break
      }
    }
    if (target) {
      const last = target.segments[target.segments.length - 1]
      const withSpace = sameOcrGroup(last, segment) && needsSpaceBetweenLines(target.text, segment.text)
      target.segments.push(segment)
      target.text += withSpace ? ` ${segment.text}` : segment.text
      if (withSpace) target.chars.push(spaceCharBetween(last.box, segment.box))
      target.chars.push(...segment.chars)
      target.box = unionBox(target.box, segment.box)
      target.hasOcr = target.hasOcr || segment.hasOcr
      target.ocrScore = Math.min(target.ocrScore, segment.ocrScore)
    } else {
      blocks.push({
        segments: [segment],
        text: segment.text,
        chars: segment.chars.slice(),
        box: { ...segment.box },
        hasOcr: segment.hasOcr,
        ocrScore: segment.ocrScore,
      })
    }
  }
  return blocks
}

interface LabelCandidate {
  run: TextRun
  text: string
}

function labelCandidates(runs: TextRun[], box: Box, maxVertical: number): LabelCandidate[] {
  const center = boxCenterY(box)
  const candidates: LabelCandidate[] = []
  for (const run of runs) {
    if (run.box.x1 > box.x0 + 2) continue
    const text = trimText(run.text).replace(/[：:]\s*$/, '')
    if (!text || !isShortLabel(text)) continue
    if (isMarker(run.text)) continue
    if (Math.abs(boxCenterY(run.box) - center) > maxVertical) continue
    candidates.push({ run, text })
  }
  return candidates
}

function cellBand(page: PageData, box: Box): { top: number; bottom: number } | null {
  const cx = (box.x0 + box.x1) / 2
  const minSpan = Math.min(60, Math.max(24, box.x1 - box.x0))
  const spanning = page.hLines.filter(
    (line) => line.x0 <= cx + 2 && line.x1 >= cx - 2 && line.x1 - line.x0 >= minSpan,
  )
  if (spanning.length < 2) return null
  const above = spanning
    .filter((line) => line.y <= box.y0 + 2)
    .sort((a, b) => b.y - a.y)[0]
  const below = spanning
    .filter((line) => line.y >= box.y1 - 2)
    .sort((a, b) => a.y - b.y)[0]
  if (!above || !below || below.y - above.y > 280) return null
  return { top: above.y, bottom: below.y }
}

function cellLabelCandidates(
  runs: TextRun[],
  box: Box,
  band: { top: number; bottom: number },
): LabelCandidate[] {
  const candidates: LabelCandidate[] = []
  for (const run of runs) {
    if (run.box.x1 > box.x0 + 2) continue
    const text = trimText(run.text).replace(/[：:]\s*$/, '')
    if (!text || !isShortLabel(text) || isMarker(run.text)) continue
    const cy = boxCenterY(run.box)
    if (cy < band.top - 2 || cy > band.bottom + 2) continue
    candidates.push({ run, text })
  }
  return candidates
}

function labelChain(runs: TextRun[], box: Box, limit = 3, page?: PageData): LabelCandidate[] {
  const result: LabelCandidate[] = []
  let leftEdge = box.x0
  let center = boxCenterY(box)
  for (let depth = 0; depth < limit; depth++) {
    const maxVertical = depth === 0 ? Math.max(24, Math.min(80, boxHeight(box) * 1.1 + 28)) : 48
    let candidates = labelCandidates(runs, { x0: leftEdge, x1: leftEdge, y0: 0, y1: 0 }, 9999)
      .filter((candidate) => {
        if (result.some((item) => item.run.id === candidate.run.id)) return false
        if (Math.abs(boxCenterY(candidate.run.box) - center) > maxVertical) return false
        if (depth > 0 && candidate.run.box.x0 > leftEdge - 2) return false
        return true
      })
    let fromCell = false
    if (!candidates.length && depth === 0 && page) {
      const band = cellBand(page, box)
      if (band) {
        candidates = cellLabelCandidates(runs, box, band)
        fromCell = candidates.length > 0
      }
    }
    if (!candidates.length) break
    if (depth === 0) {
      if (fromCell) {
        candidates.sort((a, b) => {
          const gapA = box.x0 - a.run.box.x1
          const gapB = box.x0 - b.run.box.x1
          if (Math.abs(gapA - gapB) > 1) return gapA - gapB
          return Math.abs(boxCenterY(a.run.box) - center) - Math.abs(boxCenterY(b.run.box) - center)
        })
      } else {
        const inside = (candidate: LabelCandidate) => {
          const cy = boxCenterY(candidate.run.box)
          return cy >= box.y0 - 2 && cy <= box.y1 + 2
        }
        candidates.sort((a, b) => {
          const insideA = inside(a)
          const insideB = inside(b)
          if (insideA !== insideB) return insideA ? -1 : 1
          const dyDiff = Math.abs(boxCenterY(a.run.box) - center) - Math.abs(boxCenterY(b.run.box) - center)
          if (Math.abs(dyDiff) > 1) return dyDiff
          return b.run.box.x1 - a.run.box.x1
        })
      }
    } else {
      candidates.sort((a, b) => b.run.box.x1 - a.run.box.x1 || Math.abs(boxCenterY(a.run.box) - center) - Math.abs(boxCenterY(b.run.box) - center))
    }
    const picked = candidates[0]
    if (depth === 0) {
      center = boxCenterY(picked.run.box)
    }
    result.push(picked)
    leftEdge = picked.run.box.x0
  }
  return result.reverse()
}

function parentHeading(runs: TextRun[], box: Box): string {
  let best: { text: string; gap: number } | null = null
  for (const run of runs) {
    const text = trimText(run.text)
    if (!text || !/[：:]\s*$/.test(text)) continue
    if (Array.from(text).length > 14) continue
    if (run.box.y1 > box.y0 + 4) continue
    const gap = box.y0 - run.box.y1
    if (gap > 70) continue
    if (run.box.x0 > box.x1) continue
    if (!best || gap < best.gap) best = { text: colonLabelText(text), gap }
  }
  return best?.text ?? ''
}

function sectionAbove(runs: TextRun[], box: Box): string {
  let best: { text: string; gap: number } | null = null
  for (const run of runs) {
    const text = trimText(run.text)
    if (!text || Array.from(text).length > 20) continue
    if (run.box.y1 > box.y0 + 2) continue
    if (!/^(?:[一二三四五六七八九十]+、|填表说明|应附资料|保证书|其他需要说明的问题)/.test(text)) continue
    const gap = box.y0 - run.box.y1
    if (gap > 280) continue
    if (!best || gap < best.gap) best = { text: text.replace(/[：:]\s*$/, ''), gap }
  }
  return best?.text ?? ''
}

function sectionFromText(text: string): string {
  const trimmed = trimText(text)
  if (/^注[：:]/.test(trimmed)) return '填表说明'
  if (/^（[一二三四五六七八九十]+）/.test(trimmed)) return trimmed.slice(0, 12)
  if (/^[一二三四五六七八九十]+、/.test(trimmed)) return trimmed.slice(0, 12)
  return Array.from(trimmed).slice(0, 14).join('')
}

function topTitle(runs: TextRun[]): string {
  const candidates = runs
    .filter((run) => {
      const text = trimText(run.text)
      return (
        run.box.y0 <= 120 &&
        text.length >= 2 &&
        text.length <= 16 &&
        !isMarker(text) &&
        /\p{L}/u.test(text) &&
        !/[。；，,;!?！？]/.test(text)
      )
    })
    .sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0)
  return candidates.length ? trimText(candidates[0].text) : ''
}

function proseLabel(runs: TextRun[], block: Block, pageTitle: string): string {
  const text = trimText(block.text)
  const rawHeading = sectionAbove(runs, block.box)
  const heading = rawHeading.replace(/^[一二三四五六七八九十]+、/, '')
  if (/^[一二三四五六七八九十]+、/.test(text) && Array.from(text).length <= 18) return text
  const inlineNumber = /^(\d+)[.、]?/.exec(text)
  if (inlineNumber) {
    const title = heading || pageTitle || '正文'
    return `${title} · 第 ${inlineNumber[1]} 条`
  }
  const marker = /^（[一二三四五六七八九十]+）|^[一二三四五六七八九十]+、/.exec(text)
  if (marker) {
    const title = heading || pageTitle
    return title ? `${title} · ${marker[0]}` : marker[0]
  }
  if (isMarker(text)) {
    const title = heading || pageTitle
    const number = text.replace(/[.、]$/, '')
    return title ? `${title} · 第 ${number} 条` : `第 ${number} 条`
  }
  const rowMarker = runs.find(
    (run) =>
      isMarker(run.text) &&
      run.box.x1 <= block.box.x0 + 4 &&
      overlapY(run.box, block.box) > Math.min(boxHeight(run.box), boxHeight(block.box)) * 0.5,
  )
  if (rowMarker) {
    const title = heading || pageTitle || '正文'
    return `${title} · 第 ${trimText(rowMarker.text).replace(/[.、]$/, '')} 条`
  }
  if (heading) return `${heading} · ${Array.from(text).slice(0, 14).join('')}`
  return sectionFromText(text)
}

function rowHasCheckbox(page: PageData, box: Box): boolean {
  const center = boxCenterY(box)
  return page.checkboxes.some(
    (checkbox) =>
      Math.abs(boxCenterY(checkbox.box) - center) <= Math.max(10, boxHeight(box) * 0.8) &&
      checkbox.box.x0 >= box.x1 - 4,
  )
}

function hasRightNeighbor(runs: TextRun[], block: Block): boolean {
  return runs.some((other) => {
    if (block.segments.some((seg) => seg.runs.some((item) => item.id === other.id))) return false
    if (other.box.x0 < block.box.x1 - 2) return false
    return overlapY(other.box, block.box) > Math.min(boxHeight(other.box), boxHeight(block.box)) * 0.5
  })
}

function hasOcrInRange(runs: TextRun[], box: Box): boolean {
  return runs.some(
    (run) =>
      run.source === 'ocr' &&
      overlapX(run.box, box) > 0 &&
      overlapY(run.box, box) > 0,
  )
}

function checkboxLabel(allRuns: TextRun[], box: Box): string {
  const center = boxCenterY(box)
  const candidates = allRuns.filter((run) => {
    if (run.box.x1 > box.x0 + 2) return false
    const text = trimText(run.text).replace(/[：:]\s*$/, '')
    if (!text || !isShortLabel(text) || isMarker(run.text)) return false
    return Math.abs(boxCenterY(run.box) - center) <= Math.max(8, boxHeight(box) * 0.7)
  })
  if (!candidates.length) return '勾选项'
  const first = candidates.slice().sort((a, b) => b.box.x1 - a.box.x1)[0]
  const outer = candidates
    .filter((run) => run.box.x1 <= first.box.x0 + 2 && !OPTION_WORDS.test(trimText(run.text)))
    .sort((a, b) => a.box.x0 - b.box.x0)[0]
  const firstText = trimText(first.text).replace(/[：:]\s*$/, '')
  const outerText = outer ? trimText(outer.text).replace(/[：:]\s*$/, '') : ''
  return outerText && outerText !== firstText ? `${outerText} / ${firstText}` : firstText
}

function resolveBlockLabel(
  page: PageData,
  runs: TextRun[],
  block: Block,
  inlineLabel: string | null,
  pageTitle: string,
): { label: string; role: 'value' | 'fixed'; labelText?: string; valueStart: number; labelBox?: Box } {
  if (inlineLabel) {
    const parent = GENERIC_LABELS.has(inlineLabel) ? parentHeading(runs, block.box) : ''
    return {
      label: parent ? `${parent} / ${inlineLabel}` : inlineLabel,
      role: inlineLabel === '注' ? 'fixed' : 'value',
      labelText: inlineLabel,
      valueStart: 0,
    }
  }
  const chain = labelChain(runs, block.box, 3, page).map((item) => item.text)
  const label = chain.join(' / ')
  if (page.checkboxes.length < 3 && page.hLines.length < 3) {
    return { label: label || proseLabel(runs, block, pageTitle), role: 'fixed', valueStart: 0 }
  }
  const trimmed = trimText(block.text)
  if (isMarker(trimmed) || /[：:]\s*$/.test(trimmed) || FIXED_HEADINGS.has(trimmed)) {
    return { label: label || trimmed, role: 'fixed', valueStart: 0 }
  }
  if (rowHasCheckbox(page, block.box) && isShortLabel(trimmed) && !isDataLike(trimmed)) {
    return { label: label || trimmed, role: 'fixed', valueStart: 0 }
  }
  if (!label && isShortLabel(trimmed) && !isDataLike(trimmed) && !hasRightNeighbor(runs, block)) {
    return { label: trimmed, role: 'fixed', valueStart: 0 }
  }
  if (label) return { label, role: 'value', valueStart: 0 }
  const heading = sectionAbove(runs, block.box)
  return { label: heading || sectionFromText(block.text), role: 'value', valueStart: 0 }
}

export function buildPageFields(page: PageData): PageFields {
  const allRuns = page.runs.slice()
  const pageTitle = topTitle(allRuns)
  const { pairs, consumed } = pairColonLabels(allRuns)
  const fields: FieldModel[] = []
  const remaining: TextRun[] = []

  for (const pair of pairs) {
    const label = colonLabelText(pair.labelRun.text)
    const valueText = pair.valueRun.text
    fields.push({
      id: `p${page.page}-paired-${fields.length}`,
      page: page.page,
      box: unionBox(pair.labelBox, pair.valueRun.box),
      label,
      labelBox: pair.labelBox,
      labelText: label,
      chars: runChars(pair.valueRun),
      text: valueText,
      role: 'value',
      hasOcr: pair.valueRun.source === 'ocr',
      ocrScore: pair.valueRun.source === 'ocr' ? pair.valueRun.score : 1,
      labelHasOcr: pair.labelRun.source === 'ocr',
      valueStart: 0,
    })
  }
  for (const run of allRuns) {
    if (!consumed.has(run.id)) remaining.push(run)
  }

  const segments = buildSegments(remaining)
  const blocks = buildBlocks(page, segments)

  for (const block of blocks) {
    const inline = inlineColonInfo(block.chars)
    const formLike = page.checkboxes.length >= 3 || page.hLines.length >= 3
    const valueText = inline ? block.text.slice(block.text.search(/[：:]/) + 1).trim() : ''
    if (inline && (formLike || Array.from(valueText).length <= 30)) {
      const parent = GENERIC_LABELS.has(inline.label) ? parentHeading(allRuns, block.box) : ''
      const role: 'value' | 'fixed' = inline.label === '注' ? 'fixed' : 'value'
      fields.push({
        id: `p${page.page}-inline-${fields.length}`,
        page: page.page,
        box: block.box,
        label: parent ? `${parent} / ${inline.label}` : inline.label,
        chars: block.chars,
        text: block.text,
        role,
        hasOcr: block.hasOcr,
        ocrScore: block.ocrScore,
        labelHasOcr: block.hasOcr,
        valueStart: inline.valueStart,
      })
      continue
    }
    if (/[：:]\s*$/.test(trimText(block.text))) {
      let end = block.chars.length
      while (end > 0 && /\s/.test(block.chars[end - 1].ch)) end -= 1
      if (end > 0 && /[：:]/.test(block.chars[end - 1].ch)) end -= 1
      while (end > 0 && /\s/.test(block.chars[end - 1].ch)) end -= 1
      const trimmedChars = block.chars.slice(0, end)
      const trimmedText = trimmedChars.map((item) => item.ch).join('')
      const resolved = resolveBlockLabel(page, allRuns, { ...block, text: trimmedText }, null, pageTitle)
      fields.push({
        id: `p${page.page}-block-${fields.length}`,
        page: page.page,
        box: block.box,
        label: resolved.label,
        chars: trimmedChars,
        text: trimmedText,
        role: resolved.role,
        hasOcr: block.hasOcr,
        ocrScore: block.ocrScore,
        valueStart: 0,
      })
      continue
    }
    const resolved = resolveBlockLabel(page, allRuns, block, null, pageTitle)
    fields.push({
      id: `p${page.page}-block-${fields.length}`,
      page: page.page,
      box: block.box,
      label: resolved.label,
      chars: block.chars,
      text: block.text,
      role: resolved.role,
      hasOcr: block.hasOcr,
      ocrScore: block.ocrScore,
      valueStart: 0,
    })
  }

  for (const field of fields) {
    field.label = `${field.label}`.trim()
  }

  const checkboxes: CheckboxField[] = page.checkboxes.map((checkbox, index) => {
    const label = checkboxLabel(allRuns, checkbox.box)
    const sameRow = allRuns.filter(
      (run) =>
        run.box.x1 <= checkbox.box.x0 + 2 &&
        Math.abs(boxCenterY(run.box) - boxCenterY(checkbox.box)) <= Math.max(8, boxHeight(checkbox.box) * 0.7),
    )
    return {
      id: `p${page.page}-checkbox-${index}`,
      page: page.page,
      box: checkbox.box,
      checked: checkbox.checked,
      label,
      hasOcr: sameRow.some((run) => run.source === 'ocr') || hasOcrInRange(allRuns, checkbox.box),
      role: 'value',
      ocrScore: sameRow.filter((run) => run.source === 'ocr').reduce((score, run) => Math.min(score, run.score), 1),
    }
  })

  return { page: page.page, fields, checkboxes }
}
