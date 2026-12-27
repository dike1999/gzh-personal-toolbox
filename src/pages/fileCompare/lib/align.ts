import type {
  Box,
  CalibrationRegion,
  CheckboxField,
  CompareResult,
  DiffItem,
  DocumentData,
  FieldModel,
  FieldRegion,
  PageData,
  PageFields,
} from '../types'
import { calibrationOverride } from './calibration.ts'
import { boxOverlapsAny, checkboxDiffItem, compareCharText, labelDiffItem, missingFieldItem } from './diff.ts'
import { buildPageFields } from './fields.ts'
import { extractDocIdentity } from './identity.ts'

interface NormBox {
  x0: number
  y0: number
  x1: number
  y1: number
}

interface FieldCandidate {
  aIndex: number
  bIndex: number
  score: number
  centerDist: number
}

interface PagePair { a: number | null; b: number | null }
interface MatchedField { aIndex: number; bIndex: number; uncertain: boolean }
const LOW_OCR_SCORE = 0.65
const MATCH_REVIEW_SCORE = 0.45
const MATCH_REVIEW_DISTANCE = 0.06
const MATCH_REVIEW_MARGIN = 0.08
const pageFieldsCache = new WeakMap<DocumentData, PageFields[]>()

function normalize(box: Box, width: number, height: number): NormBox {
  return {
    x0: box.x0 / Math.max(width, 1),
    y0: box.y0 / Math.max(height, 1),
    x1: box.x1 / Math.max(width, 1),
    y1: box.y1 / Math.max(height, 1),
  }
}

function overlapLength(a0: number, a1: number, b0: number, b1: number): number {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0))
}

function diceSimilarity(a: string, b: string): number {
  const left = Array.from(a.replace(/\s+/g, ''))
  const right = Array.from(b.replace(/\s+/g, ''))
  if (!left.length || !right.length) return 0
  if (left.length === 1 || right.length === 1) return left[0] === right[0] ? 1 : 0
  const grams = (chars: string[]) => {
    const map = new Map<string, number>()
    for (let i = 0; i < chars.length - 1; i++) {
      const key = chars[i] + chars[i + 1]
      map.set(key, (map.get(key) ?? 0) + 1)
    }
    return map
  }
  const ga = grams(left)
  const gb = grams(right)
  let common = 0
  let total = 0
  for (const [key, count] of ga) {
    common += Math.min(count, gb.get(key) ?? 0)
    total += count
  }
  for (const count of gb.values()) total += count
  return total ? (2 * common) / total : 0
}

function pageFingerprint(page: PageData): string {
  return page.runs.map((run) => run.text).join(' ').normalize('NFKC').replace(/\s+/gu, '').slice(0, 4000)
}

function pageMatchScore(a: PageData, b: PageData): number {
  const text = diceSimilarity(pageFingerprint(a), pageFingerprint(b))
  const width = Math.min(a.width, b.width) / Math.max(a.width, b.width, 1)
  const height = Math.min(a.height, b.height) / Math.max(a.height, b.height, 1)
  return text * 1.5 + ((width + height) / 2) * 0.2 - 1
}

function alignPages(pagesA: PageData[], pagesB: PageData[]): PagePair[] {
  const gap = -0.4
  const width = pagesB.length + 1
  const scores = new Float64Array((pagesA.length + 1) * width)
  const choices = new Uint8Array(scores.length)
  for (let i = 1; i <= pagesA.length; i++) { scores[i * width] = i * gap; choices[i * width] = 1 }
  for (let j = 1; j <= pagesB.length; j++) { scores[j] = j * gap; choices[j] = 2 }
  for (let i = 1; i <= pagesA.length; i++) {
    for (let j = 1; j <= pagesB.length; j++) {
      const offset = i * width + j
      const matchScore = pageMatchScore(pagesA[i - 1], pagesB[j - 1])
      const diagonal = scores[(i - 1) * width + j - 1] + matchScore
      const removeA = scores[(i - 1) * width + j] + gap
      const removeB = scores[offset - 1] + gap
      const blankPair = pagesA[i - 1].runs.length === 0 && pagesB[j - 1].runs.length === 0
      if ((matchScore >= gap * 2 || blankPair) && diagonal >= removeA && diagonal >= removeB) { scores[offset] = diagonal; choices[offset] = 0 }
      else if (removeA >= removeB) { scores[offset] = removeA; choices[offset] = 1 }
      else { scores[offset] = removeB; choices[offset] = 2 }
    }
  }
  const pairs: PagePair[] = []
  let i = pagesA.length
  let j = pagesB.length
  while (i > 0 || j > 0) {
    const choice = choices[i * width + j]
    if (i > 0 && j > 0 && choice === 0) { pairs.push({ a: i - 1, b: j - 1 }); i--; j-- }
    else if (i > 0 && (j === 0 || choice === 1)) { pairs.push({ a: i - 1, b: null }); i-- }
    else { pairs.push({ a: null, b: j - 1 }); j-- }
  }
  return pairs.reverse()
}

function getPageFields(document: DocumentData): PageFields[] {
  const cached = pageFieldsCache.get(document)
  if (cached) return cached
  const fields = document.pages.map((page) => buildPageFields(page))
  pageFieldsCache.set(document, fields)
  return fields
}

function valueBox(field: FieldModel): Box {
  const start = Math.max(0, Math.min(field.chars.length, field.valueStart))
  const sliced = field.chars.slice(start).filter((item) => !item.virtual)
  const real = sliced.length ? sliced : field.chars.filter((item) => !item.virtual)
  if (!real.length) return field.box
  return {
    x0: Math.min(...real.map((item) => item.box.x0)),
    y0: Math.min(...real.map((item) => item.box.y0)),
    x1: Math.max(...real.map((item) => item.box.x1)),
    y1: Math.max(...real.map((item) => item.box.y1)),
  }
}

function calibrateFields(page: PageData, pageFields: PageFields, rules: CalibrationRegion[]): PageFields {
  if (!rules.length) return pageFields
  return {
    ...pageFields,
    fields: pageFields.fields.map((field) => {
      const override = calibrationOverride(field.page, field.box, page.width, page.height, rules)
      return override && override !== field.role ? { ...field, role: override } : field
    }),
    checkboxes: pageFields.checkboxes.map((checkbox) => {
      const override = calibrationOverride(checkbox.page, checkbox.box, page.width, page.height, rules)
      return override && override !== checkbox.role ? { ...checkbox, role: override } : checkbox
    }),
  }
}

function fieldRegionsOf(pageFields: PageFields): FieldRegion[] {
  return [
    ...pageFields.fields.map((field) => ({
      box: valueBox(field),
      hitBox: field.box,
      role: field.role,
      kind: 'field' as const,
    })),
    ...pageFields.checkboxes.map((checkbox) => ({
      box: checkbox.box,
      hitBox: checkbox.box,
      role: checkbox.role,
      kind: 'checkbox' as const,
    })),
  ]
}

function pairedFilled(
  pageA: PageData,
  a: { box: Box; role: 'value' | 'fixed' },
  pageB: PageData,
  b: { box: Box; role: 'value' | 'fixed' },
  rules: CalibrationRegion[],
): boolean {
  const aOverride = calibrationOverride(pageA.page, a.box, pageA.width, pageA.height, rules)
  const bOverride = calibrationOverride(pageB.page, b.box, pageB.width, pageB.height, rules)
  const override = aOverride ?? bOverride
  return override ? override === 'value' : a.role === 'value' || b.role === 'value'
}

function matchFields(
  aFields: FieldModel[],
  bFields: FieldModel[],
  wa: number,
  ha: number,
  wb: number,
  hb: number,
): MatchedField[] {
  const candidates: FieldCandidate[] = []
  for (let ai = 0; ai < aFields.length; ai++) {
    const a = aFields[ai]
    const na = normalize(a.box, wa, ha)
    const acx = (na.x0 + na.x1) / 2
    const acy = (na.y0 + na.y1) / 2
    for (let bi = 0; bi < bFields.length; bi++) {
      const b = bFields[bi]
      const nb = normalize(b.box, wb, hb)
      const bcx = (nb.x0 + nb.x1) / 2
      const bcy = (nb.y0 + nb.y1) / 2
      const aHeight = Math.max(0.004, na.y1 - na.y0)
      const bHeight = Math.max(0.004, nb.y1 - nb.y0)
      const aWidth = Math.max(0.004, na.x1 - na.x0)
      const bWidth = Math.max(0.004, nb.x1 - nb.x0)
      const yOverlap = overlapLength(na.y0, na.y1, nb.y0, nb.y1) / Math.min(aHeight, bHeight)
      const xOverlap = overlapLength(na.x0, na.x1, nb.x0, nb.x1) / Math.min(aWidth, bWidth)
      const centerDist = Math.abs(acy - bcy) + Math.abs(acx - bcx) * 0.25
      const labelMatch = Boolean(a.labelText && b.labelText && a.labelText === b.labelText)
      const eligible =
        (yOverlap >= 0.25 && xOverlap >= 0.25) ||
        centerDist <= 0.03 ||
        (labelMatch && yOverlap >= 0.05)
      if (!eligible) continue
      const textSim = diceSimilarity(a.text, b.text)
      const labelBoost = labelMatch ? 0.35 : 0
      const score =
        centerDist * 5 +
        (1 - Math.min(1, yOverlap)) * 0.4 +
        (1 - Math.min(1, xOverlap)) * 0.15 -
        textSim * 0.7 -
        labelBoost
      candidates.push({ aIndex: ai, bIndex: bi, score, centerDist })
    }
  }
  candidates.sort((x, y) => x.score - y.score || x.aIndex - y.aIndex || x.bIndex - y.bIndex)
  const usedA = new Set<number>()
  const usedB = new Set<number>()
  const byA = new Map<number, FieldCandidate[]>()
  const byB = new Map<number, FieldCandidate[]>()
  for (const candidate of candidates) {
    const listA = byA.get(candidate.aIndex) ?? []
    listA.push(candidate)
    byA.set(candidate.aIndex, listA)
    const listB = byB.get(candidate.bIndex) ?? []
    listB.push(candidate)
    byB.set(candidate.bIndex, listB)
  }
  const pairs: MatchedField[] = []
  for (const candidate of candidates) {
    if (usedA.has(candidate.aIndex) || usedB.has(candidate.bIndex)) continue
    usedA.add(candidate.aIndex)
    usedB.add(candidate.bIndex)
    const nextA = byA.get(candidate.aIndex)?.find((item) => item.bIndex !== candidate.bIndex)?.score
    const nextB = byB.get(candidate.bIndex)?.find((item) => item.aIndex !== candidate.aIndex)?.score
    const nextScore = Math.min(nextA ?? Number.POSITIVE_INFINITY, nextB ?? Number.POSITIVE_INFINITY)
    const closeAlternative = Number.isFinite(nextScore) && nextScore - candidate.score <= MATCH_REVIEW_MARGIN
    pairs.push({
      aIndex: candidate.aIndex,
      bIndex: candidate.bIndex,
      uncertain:
        candidate.score >= MATCH_REVIEW_SCORE ||
        candidate.centerDist >= MATCH_REVIEW_DISTANCE ||
        closeAlternative,
    })
  }
  return pairs
}

function matchCheckboxes(
  aList: CheckboxField[],
  bList: CheckboxField[],
  wa: number,
  ha: number,
  wb: number,
  hb: number,
): Array<[number, number]> {
  const candidates: FieldCandidate[] = []
  for (let ai = 0; ai < aList.length; ai++) {
    const a = aList[ai]
    const na = normalize(a.box, wa, ha)
    for (let bi = 0; bi < bList.length; bi++) {
      const b = bList[bi]
      const nb = normalize(b.box, wb, hb)
      const dx = (na.x0 + na.x1) / 2 - (nb.x0 + nb.x1) / 2
      const dy = (na.y0 + na.y1) / 2 - (nb.y0 + nb.y1) / 2
      const dist = Math.hypot(dx, dy)
      if (dist > 0.04) continue
      const labelBoost = a.label && b.label && a.label === b.label ? 0.02 : 0
      candidates.push({ aIndex: ai, bIndex: bi, score: dist - labelBoost, centerDist: dist })
    }
  }
  candidates.sort((x, y) => x.score - y.score || x.aIndex - y.aIndex || x.bIndex - y.bIndex)
  const usedA = new Set<number>()
  const usedB = new Set<number>()
  const pairs: Array<[number, number]> = []
  for (const candidate of candidates) {
    if (usedA.has(candidate.aIndex) || usedB.has(candidate.bIndex)) continue
    usedA.add(candidate.aIndex)
    usedB.add(candidate.bIndex)
    pairs.push([candidate.aIndex, candidate.bIndex])
  }
  return pairs
}

function pageLabel(page: number, label: string): string {
  return `第 ${page} 页 · ${label || '正文'}`
}

function pairedLabel(a: string, b: string): string {
  const marker = /(?:^|·\s*)(?:（[一二三四五六七八九十]+）|[一二三四五六七八九十]+、|\d+[.、]\s*)/
  if (marker.test(a)) return a
  if (marker.test(b)) return b
  return a || b
}

const VERIFY_CODE_LOCATION = /(?:^|·\s*)校验码$/

function formatPageSpan(pages: number[]): string {
  const sorted = Array.from(new Set(pages)).sort((a, b) => a - b)
  const parts: string[] = []
  let start = sorted[0]
  let prev = sorted[0]
  for (let index = 1; index <= sorted.length; index += 1) {
    const current = sorted[index]
    if (current === prev + 1) {
      prev = current
      continue
    }
    parts.push(start === prev ? `${start}` : `${start}–${prev}`)
    start = current
    prev = current
  }
  return parts.join('、')
}

function mergeRepeatedVerifyCodes(diffs: DiffItem[]): DiffItem[] {
  const groups = new Map<string, DiffItem[]>()
  const result: DiffItem[] = []
  for (const diff of diffs) {
    if (!VERIFY_CODE_LOCATION.test(diff.location)) {
      result.push(diff)
      continue
    }
    const key = `${diff.type}\u0000${diff.hasOcr ? 1 : 0}\u0000${diff.aText}\u0000${diff.bText}`
    const list = groups.get(key) ?? []
    list.push(diff)
    groups.set(key, list)
  }
  for (const list of groups.values()) {
    const pages = Array.from(
      new Set(list.flatMap((diff) => (diff.pages?.length ? diff.pages : [diff.page]))),
    ).sort((a, b) => a - b)
    if (list.length < 2 || pages.length < 2) {
      result.push(...list)
      continue
    }
    list.sort((a, b) => a.page - b.page)
    const first = list[0]
    const span = formatPageSpan(pages)
    result.push({
      ...first,
      id: `${first.id}-merged`,
      page: pages[0],
      pages,
      location: `第 ${span} 页 · 校验码`,
      reason: `${first.reason}；同值校验码在第 ${span} 页重复出现，已合并为一条`,
    })
  }
  return result
}

export function compareDocuments(
  docA: DocumentData,
  docB: DocumentData,
  calibrationRules: CalibrationRegion[] = [],
): CompareResult {
  const pagePairs = alignPages(docA.pages, docB.pages)
  const pageCount = pagePairs.length
  const diffs: DiffItem[] = []
  const warnings: string[] = []
  const baseFieldsA = getPageFields(docA)
  const baseFieldsB = getPageFields(docB)
  const pageFieldsA: PageFields[] = docA.pages.map((page, index) =>
    calibrateFields(page, baseFieldsA[index], calibrationRules),
  )
  const pageFieldsB: PageFields[] = docB.pages.map((page, index) =>
    calibrateFields(page, baseFieldsB[index], calibrationRules),
  )
  const identityA = extractDocIdentity(docA, pageFieldsA)
  const identityB = extractDocIdentity(docB, pageFieldsB)
  let ocrRuns = 0
  for (const page of docA.pages) ocrRuns += page.runs.filter((run) => run.source === 'ocr').length
  for (const page of docB.pages) ocrRuns += page.runs.filter((run) => run.source === 'ocr').length

  if (docA.pages.length !== docB.pages.length) {
    warnings.push(`页数不一致：文件 A 共 ${docA.pages.length} 页，文件 B 共 ${docB.pages.length} 页`)
  }

  for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
    const pageNo = pageIndex + 1
    const pair = pagePairs[pageIndex]
    const pageA = pair.a === null ? undefined : docA.pages[pair.a]
    const pageB = pair.b === null ? undefined : docB.pages[pair.b]
    if (!pageA || !pageB) {
      const side = pageA ? 'A' : 'B'
      const fieldCount = side === 'A'
        ? pageFieldsA[pair.a!].fields.length + pageFieldsA[pair.a!].checkboxes.length
        : pageFieldsB[pair.b!].fields.length + pageFieldsB[pair.b!].checkboxes.length
      diffs.push({
        id: `page-${pageNo}-missing`,
        page: pageNo,
        location: `第 ${pageNo} 页`,
        type: side === 'A' ? '漏填' : '多填',
        isFilled: false,
        highlighted: false,
        hasOcr: false,
        aText: side === 'A' ? `文件 A 第 ${pageNo} 页（${fieldCount} 个字段）` : '',
        bText: side === 'B' ? `文件 B 第 ${pageNo} 页（${fieldCount} 个字段）` : '',
        aSpans: side === 'A' ? [{ kind: 'removed', text: `整页内容（${fieldCount} 个字段）` }] : [],
        bSpans: side === 'B' ? [{ kind: 'added', text: `整页内容（${fieldCount} 个字段）` }] : [],
        reason: side === 'A'
          ? `文件 B 无第 ${pageNo} 页，疑似整页漏填`
          : `文件 B 多出第 ${pageNo} 页`,
        marksA: [],
        marksB: [],
        orderY: 0,
        orderX: 0,
      })
      continue
    }

    const fieldsA = pageFieldsA[pair.a!].fields
    const fieldsB = pageFieldsB[pair.b!].fields
    const highlightsA = pageA.highlights
    const highlightsB = pageB.highlights
    const pairs = matchFields(fieldsA, fieldsB, pageA.width, pageA.height, pageB.width, pageB.height)
    const usedA = new Set<number>()
    const usedB = new Set<number>()

    for (const pairMatch of pairs) {
      const ai = pairMatch.aIndex
      const bi = pairMatch.bIndex
      usedA.add(ai)
      usedB.add(bi)
      const a = fieldsA[ai]
      const b = fieldsB[bi]
      const highlighted = boxOverlapsAny(a.box, highlightsA) || boxOverlapsAny(b.box, highlightsB)
      const hasOcr = a.hasOcr || b.hasOcr
      const valueBoxA = valueBox(a)
      const valueBoxB = valueBox(b)
      const orderY = Math.min(a.box.y0, b.box.y0)
      const orderX = Math.min(a.box.x0, b.box.x0)
      if (a.labelText && b.labelText && a.labelText !== b.labelText) {
        const labelHasOcr = (a.labelHasOcr ?? a.hasOcr) || (b.labelHasOcr ?? b.hasOcr)
        const item = labelDiffItem(a.labelText, b.labelText, {
          id: `p${pageNo}-label-${ai}-${bi}`,
          page: pageNo,
          location: pageLabel(pageNo, '字段标签'),
          isFilled: false,
          highlighted,
          hasOcr: labelHasOcr,
          lowConfidence: (a.labelHasOcr && a.ocrScore < LOW_OCR_SCORE) || (b.labelHasOcr && b.ocrScore < LOW_OCR_SCORE),
          matchUncertain: pairMatch.uncertain,
          rectA: a.labelBox ?? a.box,
          rectB: b.labelBox ?? b.box,
          orderY,
          orderX,
        })
        if (item) diffs.push(item)
      }
      const item = compareCharText(a.chars, b.chars, {
        id: `p${pageNo}-value-${ai}-${bi}`,
        page: pageNo,
        location: pageLabel(pageNo, pairedLabel(a.label, b.label)),
        isFilled: pairedFilled(pageA, a, pageB, b, calibrationRules),
        highlighted,
        hasOcr,
        lowConfidence: (a.hasOcr && a.ocrScore < LOW_OCR_SCORE) || (b.hasOcr && b.ocrScore < LOW_OCR_SCORE),
        matchUncertain: pairMatch.uncertain,
        rectA: valueBoxA,
        rectB: valueBoxB,
        orderY,
        orderX,
        valueStartA: a.valueStart,
        valueStartB: b.valueStart,
        ignoreSpaces: hasOcr,
      })
      if (item) diffs.push(item)
    }

    for (let ai = 0; ai < fieldsA.length; ai++) {
      if (usedA.has(ai)) continue
      const a = fieldsA[ai]
      diffs.push(
        missingFieldItem(a, 'A', {
          id: `p${pageNo}-missing-a-${ai}`,
          page: pageNo,
          location: pageLabel(pageNo, a.label),
          highlighted: boxOverlapsAny(a.box, highlightsA),
          hasOcr: a.hasOcr,
          lowConfidence: a.hasOcr && a.ocrScore < LOW_OCR_SCORE,
          orderY: a.box.y0,
          orderX: a.box.x0,
        }),
      )
    }
    for (let bi = 0; bi < fieldsB.length; bi++) {
      if (usedB.has(bi)) continue
      const b = fieldsB[bi]
      diffs.push(
        missingFieldItem(b, 'B', {
          id: `p${pageNo}-extra-b-${bi}`,
          page: pageNo,
          location: pageLabel(pageNo, b.label),
          highlighted: boxOverlapsAny(b.box, highlightsB),
          hasOcr: b.hasOcr,
          lowConfidence: b.hasOcr && b.ocrScore < LOW_OCR_SCORE,
          orderY: b.box.y0,
          orderX: b.box.x0,
        }),
      )
    }

    const checkboxesA = pageFieldsA[pair.a!].checkboxes
    const checkboxesB = pageFieldsB[pair.b!].checkboxes
    const checkboxPairs = matchCheckboxes(
      checkboxesA,
      checkboxesB,
      pageA.width,
      pageA.height,
      pageB.width,
      pageB.height,
    )
    const usedCbA = new Set<number>()
    const usedCbB = new Set<number>()
    for (const [ai, bi] of checkboxPairs) {
      usedCbA.add(ai)
      usedCbB.add(bi)
      const a = checkboxesA[ai]
      const b = checkboxesB[bi]
      if (a.checked === b.checked) continue
      const highlighted = boxOverlapsAny(a.box, highlightsA) || boxOverlapsAny(b.box, highlightsB)
      diffs.push(
        checkboxDiffItem(a, b, {
          id: `p${pageNo}-cb-${ai}-${bi}`,
          page: pageNo,
          location: pageLabel(pageNo, a.label || b.label),
          isFilled: pairedFilled(pageA, a, pageB, b, calibrationRules),
          highlighted,
          hasOcr: a.hasOcr || b.hasOcr,
          lowConfidence: (a.hasOcr && a.ocrScore < LOW_OCR_SCORE) || (b.hasOcr && b.ocrScore < LOW_OCR_SCORE),
          orderY: Math.min(a.box.y0, b.box.y0),
          orderX: Math.min(a.box.x0, b.box.x0),
        }),
      )
    }
    for (let ai = 0; ai < checkboxesA.length; ai++) {
      if (usedCbA.has(ai)) continue
      const a = checkboxesA[ai]
      diffs.push(
        checkboxDiffItem(a, undefined, {
          id: `p${pageNo}-cb-missing-a-${ai}`,
          page: pageNo,
          location: pageLabel(pageNo, a.label),
          isFilled: a.role === 'value',
          highlighted: boxOverlapsAny(a.box, highlightsA),
          hasOcr: a.hasOcr,
          lowConfidence: a.hasOcr && a.ocrScore < LOW_OCR_SCORE,
          orderY: a.box.y0,
          orderX: a.box.x0,
        }),
      )
    }
    for (let bi = 0; bi < checkboxesB.length; bi++) {
      if (usedCbB.has(bi)) continue
      const b = checkboxesB[bi]
      diffs.push(
        checkboxDiffItem(undefined, b, {
          id: `p${pageNo}-cb-extra-b-${bi}`,
          page: pageNo,
          location: pageLabel(pageNo, b.label),
          isFilled: b.role === 'value',
          highlighted: boxOverlapsAny(b.box, highlightsB),
          hasOcr: b.hasOcr,
          lowConfidence: b.hasOcr && b.ocrScore < LOW_OCR_SCORE,
          orderY: b.box.y0,
          orderX: b.box.x0,
        }),
      )
    }
  }

  const mergedDiffs = mergeRepeatedVerifyCodes(diffs)
  mergedDiffs.sort(
    (a, b) =>
      Number(b.isFilled) - Number(a.isFilled) ||
      Number(a.hasOcr) - Number(b.hasOcr) ||
      Number(b.highlighted) - Number(a.highlighted) ||
      a.page - b.page ||
      a.orderY - b.orderY ||
      a.orderX - b.orderX ||
      a.id.localeCompare(b.id),
  )
  const pageDiffCounts = new Array(pageCount).fill(0)
  for (const diff of mergedDiffs) {
    const pages = diff.pages?.length ? diff.pages : [diff.page]
    for (const page of pages) {
      if (page >= 1 && page <= pageCount) pageDiffCounts[page - 1] += 1
    }
  }
  return {
    pageCount,
    pageCountA: docA.pages.length,
    pageCountB: docB.pages.length,
    pageSizesA: pagePairs.map((pair) => pair.a === null ? { width: 595, height: 842 } : { width: docA.pages[pair.a].width, height: docA.pages[pair.a].height }),
    pageSizesB: pagePairs.map((pair) => pair.b === null ? { width: 595, height: 842 } : { width: docB.pages[pair.b].width, height: docB.pages[pair.b].height }),
    pageNumbersA: pagePairs.map((pair) => pair.a === null ? null : pair.a + 1),
    pageNumbersB: pagePairs.map((pair) => pair.b === null ? null : pair.b + 1),
    highlightsA: pagePairs.map((pair) => pair.a === null ? [] : docA.pages[pair.a].highlights),
    highlightsB: pagePairs.map((pair) => pair.b === null ? [] : docB.pages[pair.b].highlights),
    fieldRegionsA: pagePairs.map((pair) => pair.a === null ? [] : fieldRegionsOf(pageFieldsA[pair.a])),
    fieldRegionsB: pagePairs.map((pair) => pair.b === null ? [] : fieldRegionsOf(pageFieldsB[pair.b])),
    diffs: mergedDiffs,
    pageDiffCounts,
    ocrRegions: ocrRuns,
    warnings,
    identityA,
    identityB,
  }
}
