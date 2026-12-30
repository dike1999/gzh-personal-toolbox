import type {
  CompareExportCombo,
  CompareExportDiff,
  CompareExportPayload,
  CompareIdentityFields,
} from '../../../shared/types'
import type { CompareResult, DiffItem, FieldSourceMode } from '../types'
import { autoSourceOf, EMPTY_IDENTITY, resolveSourceIdentity } from './identity.ts'
import { applyRoleOverrides, filterSuppressedDiffs, isUnconfirmedCheckbox } from './report.ts'

export interface CompareFileStamp {
  path: string
  name: string
  size: number
  pageCount: number
  folderHint: string
}

export interface VersionReviewState {
  reviewedIds: string[]
  roleOverrides: Array<[string, boolean]>
  suppressFixedSymbolDiffs: boolean
}

export interface CompareRecordVersion {
  id: string
  createdAt: number
  files: { a: CompareFileStamp; b: CompareFileStamp }
  result: CompareResult
  review: VersionReviewState
}

export interface CompareComboRecord {
  id: string
  key: string
  createdAt: number
  versions: CompareRecordVersion[]
  bestVersionId: string | null
  fieldSource: FieldSourceMode
  manualFields: CompareIdentityFields | null
  selected: boolean
}

export interface ResolvedComboIdentity {
  fields: CompareIdentityFields
  source: 'a' | 'b' | 'manual'
  autoSource: 'a' | 'b'
}

export interface DiffStats {
  total: number
  missed: number
  extra: number
  text: number
  symbol: number
  checkbox: number
  checkboxPending: number
  ocrPending: number
}

export interface ChosenVersion {
  version: CompareRecordVersion
  index: number
  isBest: boolean
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

export function formatCompareTime(ts: number): string {
  const date = new Date(ts)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function formatVersionTime(ts: number): string {
  const date = new Date(ts)
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function pairKey(pathA: string, pathB: string): string {
  return [pathA, pathB].sort().join('\n')
}

export function folderHint(filePath: string): string {
  const segments = filePath.split(/[\\/]+/).filter(Boolean)
  if (segments.length <= 1) return ''
  segments.pop()
  return segments.slice(-2).join(' / ')
}

export function makeFileStamp(input: {
  path: string
  name: string
  size: number
  pageCount: number
}): CompareFileStamp {
  return { ...input, folderHint: folderHint(input.path) }
}

export function chosenVersion(combo: CompareComboRecord): ChosenVersion | null {
  if (!combo.versions.length) return null
  const bestIndex = combo.bestVersionId
    ? combo.versions.findIndex((version) => version.id === combo.bestVersionId)
    : -1
  const index = bestIndex >= 0 ? bestIndex : combo.versions.length - 1
  return { version: combo.versions[index], index, isBest: bestIndex >= 0 }
}

export function resolveComboIdentity(combo: CompareComboRecord): ResolvedComboIdentity {
  const chosen = chosenVersion(combo)
  const identityA = chosen?.version.result.identityA ?? EMPTY_IDENTITY
  const identityB = chosen?.version.result.identityB ?? EMPTY_IDENTITY
  const autoSource = autoSourceOf(identityA, identityB)
  if (combo.fieldSource === 'manual') {
    return {
      fields: combo.manualFields ?? { ...EMPTY_IDENTITY },
      source: 'manual',
      autoSource,
    }
  }
  const resolved = resolveSourceIdentity(combo.fieldSource, identityA, identityB)
  return { fields: resolved.fields, source: resolved.source, autoSource }
}

export function applyVersionReview(version: CompareRecordVersion): DiffItem[] {
  const overrides = new Map(version.review.roleOverrides)
  const effective = applyRoleOverrides(version.result.diffs, overrides)
  return version.review.suppressFixedSymbolDiffs ? filterSuppressedDiffs(effective) : effective
}

export function countDiffTypes(diffs: DiffItem[]): DiffStats {
  const stats: DiffStats = {
    total: diffs.length,
    missed: 0,
    extra: 0,
    text: 0,
    symbol: 0,
    checkbox: 0,
    checkboxPending: 0,
    ocrPending: 0,
  }
  for (const diff of diffs) {
    if (diff.type === '漏填') stats.missed += 1
    else if (diff.type === '多填') stats.extra += 1
    else if (diff.type === '文字不符') stats.text += 1
    else if (diff.type === '空格符号不符') stats.symbol += 1
    else if (isUnconfirmedCheckbox(diff)) stats.checkboxPending += 1
    else if (diff.type === '勾选不符') stats.checkbox += 1
  }
  return stats
}

export function summarizeVersion(version: CompareRecordVersion): DiffStats {
  const diffs = applyVersionReview(version)
  const stats = countDiffTypes(diffs)
  const reviewed = new Set(version.review.reviewedIds)
  stats.ocrPending = diffs.filter((diff) => diff.hasOcr && !reviewed.has(diff.id)).length
  return stats
}

export function locationDetail(location: string): string {
  const match = /^第\s*(\d+(?:\s*[–\-~、]\s*\d+)*)\s*页\s*[·•-]?\s*/.exec(location)
  if (!match) return location.trim() || '正文'
  const detail = location.slice(match[0].length).trim() || '正文'
  const pageSpan = match[1].trim()
  return /[–\-~、]/.test(pageSpan) ? `${detail}（第 ${pageSpan} 页）` : detail
}

function toExportDiff(diff: DiffItem, reviewed: ReadonlySet<string>): CompareExportDiff {
  const toSpans = (spans: DiffItem['aSpans'], fallbackText: string) => {
    const mapped = spans
      .filter((span) => Boolean(span.text))
      .map((span) => ({ kind: span.kind, text: span.text }))
    if (mapped.length) return mapped
    return fallbackText ? [{ kind: 'replace', text: fallbackText }] : []
  }
  return {
    page: diff.page,
    location: locationDetail(diff.location),
    type: diff.type,
    aText: diff.aText,
    bText: diff.bText,
    aSpans: toSpans(diff.aSpans, diff.aText),
    bSpans: toSpans(diff.bSpans, diff.bText),
    reason: diff.reason,
    hasOcr: diff.hasOcr,
    reviewed: reviewed.has(diff.id),
    lowConfidence: Boolean(diff.lowConfidence),
    matchUncertain: Boolean(diff.matchUncertain),
  }
}

export function buildExportPayload(
  combos: CompareComboRecord[],
  exportedAt = Date.now(),
): CompareExportPayload {
  const exported: CompareExportCombo[] = []
  for (const combo of combos) {
    if (!combo.selected) continue
    const chosen = chosenVersion(combo)
    if (!chosen) continue
    const resolved = resolveComboIdentity(combo)
    const reviewed = new Set(chosen.version.review.reviewedIds)
    const diffs = [...applyVersionReview(chosen.version)].sort(
      (a, b) =>
        a.page - b.page
        || a.orderY - b.orderY
        || a.orderX - b.orderX
        || a.id.localeCompare(b.id),
    )
    const files = chosen.version.files
    const identityFile = resolved.source === 'manual' ? resolved.autoSource : resolved.source
    exported.push({
      seq: exported.length + 1,
      versionLabel: `V${chosen.index + 1}${chosen.isBest ? '（最佳）' : '（最新）'}`,
      comparedAt: formatCompareTime(chosen.version.createdAt),
      files: {
        a: { name: files.a.name, folder: files.a.folderHint, pageCount: files.a.pageCount },
        b: { name: files.b.name, folder: files.b.folderHint, pageCount: files.b.pageCount },
      },
      identity: { ...resolved.fields },
      identityFile,
      diffs: diffs.map((diff) => toExportDiff(diff, reviewed)),
    })
  }
  return { exportedAt: formatCompareTime(exportedAt), combos: exported }
}
