import type { WatermarkLayout } from './types'

export function watermarkPoints(
  pageSize: { width: number; height: number },
  width: number,
  height: number,
  layout: WatermarkLayout,
): Array<{ cx: number; cy: number }> {
  const margin = 40
  const points: Array<{ cx: number; cy: number }> = []

  if (layout.mode === 'tile') {
    const rows = Math.min(8, Math.max(1, layout.rows ?? 3))
    const cols = Math.min(8, Math.max(1, layout.cols ?? 3))
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        points.push({
          cx:
            cols === 1
              ? pageSize.width / 2
              : margin + ((pageSize.width - margin * 2) * col) / (cols - 1),
          cy:
            rows === 1
              ? pageSize.height / 2
              : margin + ((pageSize.height - margin * 2) * row) / (rows - 1),
        })
      }
    }
  } else if (layout.mode === 'custom') {
    const xPct = Math.min(0.98, Math.max(0.02, layout.xPct ?? 0.5))
    const yPct = Math.min(0.98, Math.max(0.02, layout.yPct ?? 0.5))
    points.push({ cx: pageSize.width * xPct, cy: pageSize.height * (1 - yPct) })
  } else if (layout.mode === 'position') {
    const position = layout.position ?? 'center'
    const [vertical, horizontal = position] = position.split('-')
    points.push({
      cx:
        horizontal === 'left'
          ? margin + width / 2
          : horizontal === 'right'
            ? pageSize.width - margin - width / 2
            : pageSize.width / 2,
      cy:
        vertical === 'top'
          ? pageSize.height - margin - height / 2
          : vertical === 'bottom'
            ? margin + height / 2
            : pageSize.height / 2,
    })
  } else {
    points.push({ cx: pageSize.width / 2, cy: pageSize.height / 2 })
  }
  return points
}
