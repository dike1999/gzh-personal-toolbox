import type { PageData, TextRun } from '../types'

type PageSize = Pick<PageData, 'width' | 'height'>
type OcrLayout = Pick<PageData, 'page' | 'width' | 'height' | 'runs'> & { regionCount: number }

export function similarPageSize(a: PageSize, b: PageSize): boolean {
  return Math.abs(a.width - b.width) <= Math.min(a.width, b.width) * 0.01 &&
    Math.abs(a.height - b.height) <= Math.min(a.height, b.height) * 0.01
}

function possibleAnchors(text: string): string[] {
  return text.normalize('NFKC').replace(/\s/gu, '').match(/\p{Script=Han}{3,}|[a-z]{5,}/giu) ?? []
}

function nearSamePosition(a: TextRun, b: TextRun, pa: PageSize, pb: PageSize): boolean {
  return Math.abs(a.box.x0 / pa.width - b.box.x0 / pb.width) <= 0.025 &&
    Math.abs(a.box.y1 / pa.height - b.box.y1 / pb.height) <= 0.025
}

/** Only changes where OCR reads; this heuristic never decides that text is equal. */
export function sharedOcrPages(a: OcrLayout[], b: OcrLayout[]): Set<number> {
  const shared = new Set<number>()
  if (a.length !== b.length) return shared
  for (const [i, left] of a.entries()) {
    const right = b[i]
    const small = Math.min(left.regionCount, right.regionCount)
    const large = Math.max(left.regionCount, right.regionCount)
    if (left.page !== right.page || !similarPageSize(left, right) || small < 2 || large < small * 3 || large - small < 12) continue
    const sparseText = [left, right].every(page => page.runs.length > 0 &&
      page.runs.reduce((n, run) => n + run.text.replace(/\s/gu, '').length, 0) <= 100)
    if (!sparseText) continue
    const matches = left.runs.map(run => ({ run, nearby: right.runs.filter(other => nearSamePosition(run, other, left, right)) }))
    const positionMatches = Math.min(matches.filter(match => match.nearby.length).length, new Set(matches.flatMap(match => match.nearby)).size)
    if (positionMatches < Math.min(2, left.runs.length, right.runs.length)) continue
    const hasAnchor = matches.some(({ run, nearby }) => {
      const anchors = possibleAnchors(run.text)
      return nearby.some(other => possibleAnchors(other.text).some(anchor => anchors.includes(anchor)))
    })
    if (hasAnchor) shared.add(left.page)
  }
  return shared
}
