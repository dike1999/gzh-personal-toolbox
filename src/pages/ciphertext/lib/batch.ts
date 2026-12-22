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
