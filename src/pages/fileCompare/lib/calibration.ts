import type { Box, CalibrationRegion, FieldRegion } from '../types'

export const CALIBRATION_STORAGE_KEY = 'toolbox.compareFieldCalibration'

const MAX_RULES = 160
const SIZE_TOLERANCE = 0.05
const MATCH_OVERLAP = 0.35
const SELECTION_OVERLAP = 0.3

type NormBox = Pick<CalibrationRegion, 'x0' | 'y0' | 'x1' | 'y1'>

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

export function normalizeBox(box: Box, width: number, height: number): NormBox {
  const safeWidth = Math.max(1, width)
  const safeHeight = Math.max(1, height)
  return {
    x0: clamp01(Math.min(box.x0, box.x1) / safeWidth),
    y0: clamp01(Math.min(box.y0, box.y1) / safeHeight),
    x1: clamp01(Math.max(box.x0, box.x1) / safeWidth),
    y1: clamp01(Math.max(box.y0, box.y1) / safeHeight),
  }
}

export function makeCalibrationRegion(
  page: number,
  box: Box,
  pageWidth: number,
  pageHeight: number,
  role: 'value' | 'fixed',
): CalibrationRegion {
  const normalized = normalizeBox(box, pageWidth, pageHeight)
  return {
    page,
    ...normalized,
    role,
    pageWidth: Math.max(1, pageWidth),
    pageHeight: Math.max(1, pageHeight),
  }
}

export function overlapRatio(a: NormBox, b: NormBox): number {
  const width = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0))
  const height = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))
  const intersection = width * height
  const aArea = Math.max(0, a.x1 - a.x0) * Math.max(0, a.y1 - a.y0)
  const bArea = Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0)
  const minArea = Math.min(aArea, bArea)
  return minArea > 0 ? intersection / minArea : 0
}

function pageSizeMatches(rule: CalibrationRegion, width: number, height: number): boolean {
  const widthDiff = Math.abs(width - rule.pageWidth)
  const heightDiff = Math.abs(height - rule.pageHeight)
  return (
    widthDiff <= Math.max(2, rule.pageWidth * SIZE_TOLERANCE) &&
    heightDiff <= Math.max(2, rule.pageHeight * SIZE_TOLERANCE)
  )
}

export function ruleMatchesBox(
  rule: CalibrationRegion,
  page: number,
  box: Box,
  pageWidth: number,
  pageHeight: number,
): boolean {
  if (rule.page !== page || !pageSizeMatches(rule, pageWidth, pageHeight)) return false
  return overlapRatio(rule, normalizeBox(box, pageWidth, pageHeight)) >= MATCH_OVERLAP
}

export function calibrationOverride(
  page: number,
  box: Box,
  pageWidth: number,
  pageHeight: number,
  rules: CalibrationRegion[],
): 'value' | 'fixed' | null {
  let override: 'value' | 'fixed' | null = null
  for (const rule of rules) {
    if (ruleMatchesBox(rule, page, box, pageWidth, pageHeight)) override = rule.role
  }
  return override
}

export function matchFieldRegions(
  regions: FieldRegion[],
  selection: Box,
  pageWidth: number,
  pageHeight: number,
): FieldRegion[] {
  const selectionNorm = normalizeBox(selection, pageWidth, pageHeight)
  return regions.filter(
    (region) =>
      overlapRatio(selectionNorm, normalizeBox(region.hitBox, pageWidth, pageHeight)) >= SELECTION_OVERLAP,
  )
}

function validRule(value: unknown): CalibrationRegion | null {
  if (!value || typeof value !== 'object') return null
  const item = value as Record<string, unknown>
  const numbers = [item.x0, item.y0, item.x1, item.y1, item.pageWidth, item.pageHeight]
  if (!numbers.every((entry): entry is number => typeof entry === 'number' && Number.isFinite(entry))) {
    return null
  }
  const [x0, y0, x1, y1, pageWidth, pageHeight] = numbers
  const page = item.page
  const role = item.role
  if (typeof page !== 'number' || !Number.isInteger(page) || page < 1) return null
  if (role !== 'value' && role !== 'fixed') return null
  if (pageWidth <= 0 || pageHeight <= 0) return null
  if (x0 < 0 || y0 < 0 || x1 > 1 || y1 > 1 || x1 <= x0 || y1 <= y0) return null
  return { page, x0, y0, x1, y1, role, pageWidth, pageHeight }
}

export function sanitizeCalibrationRules(value: unknown): CalibrationRegion[] {
  if (!Array.isArray(value)) return []
  const rules: CalibrationRegion[] = []
  for (const item of value) {
    const rule = validRule(item)
    if (rule) rules.push(rule)
    if (rules.length >= MAX_RULES) break
  }
  return rules
}

export function loadCalibrationRules(): CalibrationRegion[] {
  try {
    const raw = localStorage.getItem(CALIBRATION_STORAGE_KEY)
    if (!raw) return []
    return sanitizeCalibrationRules(JSON.parse(raw))
  } catch {
    return []
  }
}

export function saveCalibrationRules(rules: CalibrationRegion[]): void {
  try {
    if (!rules.length) localStorage.removeItem(CALIBRATION_STORAGE_KEY)
    else localStorage.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(rules.slice(-MAX_RULES)))
  } catch {
    // 本地存储不可用时仅影响下次自动应用。
  }
}

export function clearCalibrationRules(): void {
  try {
    localStorage.removeItem(CALIBRATION_STORAGE_KEY)
  } catch {
    // 本地存储不可用时无需处理。
  }
}

export function addCalibrationRule(rules: CalibrationRegion[], next: CalibrationRegion): CalibrationRegion[] {
  const clean = validRule(next)
  if (!clean) return rules
  const kept = rules.filter((rule) => {
    if (rule.page !== clean.page) return true
    if (!pageSizeMatches(rule, clean.pageWidth, clean.pageHeight)) return true
    return overlapRatio(rule, clean) < 0.7
  })
  return [...kept, clean].slice(-MAX_RULES)
}
