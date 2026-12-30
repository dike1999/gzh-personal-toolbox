import type { Box, CompareResult, DiffItem } from '../types'
import { checkboxDiffItem } from './diff.ts'
import { countDiffsByPage } from './report.ts'

// Four pixels per PDF point, with up to two points of local registration drift.
export const CHECKBOX_REVIEW_SCALE = 4
export const CHECKBOX_SHIFT = 8
export const CHECKBOX_PAD = CHECKBOX_SHIFT + 1

export interface CheckboxPatch {
  width: number
  height: number
  gray: Uint8Array
}

export type CheckboxReview = { kind: 'same' } | { kind: 'state'; checked: boolean; box: Box }

type PixelReview = { kind: 'same' } | { kind: 'state'; checked: boolean; dx: number; dy: number }

function comparableTone(a: number, b: number): boolean {
  return (a < 160) === (b < 160) && Math.abs(a - b) <= 45
}

function nearbyTone(value: number, patch: CheckboxPatch, x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (comparableTone(value, patch.gray[(y + dy) * patch.width + x + dx])) return true
  }
  return false
}

/** High overlap can clear a candidate only if the ink *inside* the frame also agrees. */
export function compareCheckboxPatches(a: CheckboxPatch, b: CheckboxPatch, checked: boolean): PixelReview | undefined {
  const { width, height } = a
  if (width !== b.width || height !== b.height || width < 2 * CHECKBOX_PAD + 8 || height < 2 * CHECKBOX_PAD + 8) return
  const inset = Math.round((Math.min(width, height) - 2 * CHECKBOX_PAD) * 0.22)
  const innerX = CHECKBOX_PAD + inset
  const innerY = CHECKBOX_PAD + inset
  const innerArea = (width - innerX * 2) * (height - innerY * 2)
  let best: { score: number; fullOverlap: number; centerA: number; centerB: number; dx: number; dy: number } | undefined
  for (let dy = -CHECKBOX_SHIFT; dy <= CHECKBOX_SHIFT; dy++) {
    for (let dx = -CHECKBOX_SHIFT; dx <= CHECKBOX_SHIFT; dx++) {
      let both = 0, union = 0, frameBoth = 0, frameUnion = 0, centerA = 0, centerB = 0
      for (let y = CHECKBOX_PAD - 1; y <= height - CHECKBOX_PAD; y++) {
        for (let x = CHECKBOX_PAD - 1; x <= width - CHECKBOX_PAD; x++) {
          const grayA = a.gray[y * width + x]
          const grayB = b.gray[(y + dy) * width + x + dx]
          const inkA = Number(grayA < 160)
          const inkB = Number(grayB < 160)
          if (!inkA && !inkB) continue
          const overlap = inkA & inkB
          both += overlap
          union++
          if (x >= innerX && x < width - innerX && y >= innerY && y < height - innerY) {
            centerA += inkA
            centerB += inkB
          } else {
            frameBoth += overlap
            frameUnion++
          }
        }
      }
      if (frameUnion < Math.min(width, height) - CHECKBOX_PAD * 2 || frameBoth / frameUnion < 0.9) continue
      const fullOverlap = both / union
      const score = frameBoth / frameUnion * 0.75 + fullOverlap * 0.25
      if (!best || score > best.score) best = { score, fullOverlap, centerA, centerB, dx, dy }
    }
  }
  if (!best) return
  const { dx, dy, centerA, centerB, fullOverlap } = best
  if (checked ? centerA > innerArea * 0.06 && centerB < innerArea * 0.02
    : centerA < innerArea * 0.02 && centerB > innerArea * 0.06) {
    return { kind: 'state', checked: !checked, dx, dy }
  }
  if (fullOverlap < 0.9 || Math.abs(centerA - centerB) > Math.max(2, innerArea * 0.015) ||
      (centerA > innerArea * 0.03) !== (centerB > innerArea * 0.03)) return
  // If both corresponding frames clearly contain a mark, raster edge differences are not a state change.
  if (checked && centerA > innerArea * 0.1 && centerB > innerArea * 0.1) return { kind: 'same' }
  // Allow a single raster pixel of edge drift, but not ink with no local counterpart.
  let unexplained = 0
  for (let y = innerY; y < height - innerY; y++) for (let x = innerX; x < width - innerX; x++) {
    const toneA = a.gray[y * width + x]
    const toneB = b.gray[(y + dy) * width + x + dx]
    if (comparableTone(toneA, toneB)) continue
    if (!nearbyTone(toneA, b, x + dx, y + dy) || !nearbyTone(toneB, a, x, y)) {
      if (++unexplained > 2) return
    }
  }
  return { kind: 'same' }
}

export function singleSidedCheckbox(diff: DiffItem): { side: 'A' | 'B'; box: Box; checked: boolean } | undefined {
  if (diff.type !== '勾选不符' || Boolean(diff.rectA) === Boolean(diff.rectB)) return
  if (diff.rectA) return { side: 'A', box: diff.rectA, checked: diff.aText.startsWith('☑') }
  if (diff.rectB) return { side: 'B', box: diff.rectB, checked: diff.bText.startsWith('☑') }
}

export function applyCheckboxReviews(result: CompareResult, reviews: ReadonlyMap<string, CheckboxReview>): CompareResult {
  if (!reviews.size) return result
  const diffs = result.diffs.flatMap(diff => {
    const verified = reviews.get(diff.id)
    const source = verified && singleSidedCheckbox(diff)
    if (!source || !verified) return [diff]
    if (verified.kind === 'same') return []
    const options = { ...diff, matchUncertain: false }
    return [source.side === 'A' ? checkboxDiffItem(source, verified, options) : checkboxDiffItem(verified, source, options)]
  })
  return { ...result, diffs, pageDiffCounts: countDiffsByPage(diffs, result.pageCount) }
}
