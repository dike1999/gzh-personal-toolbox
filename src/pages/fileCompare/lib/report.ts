import type { DiffItem } from '../types'

export type DiffFilter = 'all' | 'filled' | 'fixed' | 'exact' | 'pending' | 'uncertain'

export function isFixedSymbolDiff(diff: DiffItem): boolean {
  return !diff.isFilled && diff.type === '空格符号不符'
}

export function filterSuppressedDiffs(diffs: DiffItem[]): DiffItem[] {
  return diffs.filter((diff) => !isFixedSymbolDiff(diff))
}

export function isUnconfirmedCheckbox(diff: Pick<DiffItem, 'type' | 'matchUncertain'>): boolean {
  return diff.type === '勾选不符' && diff.matchUncertain === true
}

export function isExactDiff(diff: DiffItem): boolean {
  return !diff.hasOcr && !isUnconfirmedCheckbox(diff)
}

export function filterDiffs(
  filter: DiffFilter,
  diffs: DiffItem[],
  reviewedIds: ReadonlySet<string>,
): DiffItem[] {
  if (filter === 'all') return diffs
  if (filter === 'exact') return diffs.filter(isExactDiff)
  if (filter === 'pending') return diffs.filter((diff) => diff.hasOcr && !reviewedIds.has(diff.id))
  if (filter === 'uncertain') return diffs.filter((diff) => diff.matchUncertain)
  return diffs.filter((diff) => (filter === 'filled' ? diff.isFilled : !diff.isFilled))
}

export function applyRoleOverrides(
  diffs: DiffItem[],
  overrides: ReadonlyMap<string, boolean>,
): DiffItem[] {
  if (!overrides.size) return diffs
  return diffs.map((diff) => {
    const override = overrides.get(diff.id)
    if (override === undefined || override === diff.isFilled) return diff
    return { ...diff, isFilled: override }
  })
}

export function sortFilledFirst(diffs: DiffItem[]): DiffItem[] {
  return [...diffs].sort((a, b) => Number(b.isFilled) - Number(a.isFilled))
}

export function countDiffsByPage(diffs: DiffItem[], pageCount: number): number[] {
  const counts = new Array(Math.max(0, pageCount)).fill(0)
  for (const diff of diffs) {
    const pages = diff.pages?.length ? diff.pages : [diff.page]
    for (const page of pages) {
      if (page >= 1 && page <= counts.length) counts[page - 1] += 1
    }
  }
  return counts
}
