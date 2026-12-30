import type { CiphertextPreview } from '../../../shared/types'

const MAX_PREVIEW_FILES = 20

export function mergeFilePreview(current: CiphertextPreview[], incoming: CiphertextPreview, mergePages = false) {
  const existing = current.find(item => item.filePath === incoming.filePath)
  if (!existing) return [...current, incoming].slice(-MAX_PREVIEW_FILES)

  const pages = mergePages
    ? [
        ...existing.pages.filter(page => !incoming.pages.some(next => next.page === page.page)),
        ...incoming.pages,
      ].sort((a, b) => a.page - b.page)
    : incoming.pages
  return current.map(item => item === existing ? { ...incoming, pages } : item)
}

export function checkCancelled(shouldStop?: () => boolean) {
  if (shouldStop?.()) throw new DOMException('已取消，未写出当前文件', 'AbortError')
}

export function resolveWindow(total: number, stamp: number | null, start = 0, end = 0) {
  if (![start, end].every(value => Number.isSafeInteger(value) && value >= 0) ||
      (start && end && start > end)) {
    throw new Error('请输入有效的起止页码')
  }
  return { start: start || (stamp ?? 0) + 1, end: Math.min(end || total, total) }
}

export function resolvePreviewPages(
  total: number,
  start: number,
  end: number,
  maxPages: number,
  focusPage?: number,
  requestedPages?: number[],
): number[] {
  if (requestedPages?.length) {
    return [...new Set(requestedPages.map((value) => Math.trunc(value)))]
      .filter((page) => page >= 1 && page <= total)
      .sort((a, b) => a - b)
  }
  if (focusPage) return [Math.min(total, Math.max(1, focusPage))]
  const first = start > end ? 1 : start
  const last = Math.min(total, Math.max(first, end), first + maxPages - 1)
  const pages: number[] = []
  for (let page = first; page <= last; page += 1) pages.push(page)
  return pages
}

export async function processPages<T>(
  total: number,
  process: (page: number) => Promise<T>,
  shouldStop?: () => boolean,
) {
  const results: T[] = []
  for (let page = 1; page <= total; page += 1) {
    checkCancelled(shouldStop)
    results.push(await process(page))
    checkCancelled(shouldStop)
  }
  return results
}
