import type { WatermarkOptions } from '../../src/shared/types'
import type { Options } from './operation.ts'
import { sanitizeSuffix } from '../../src/shared/pdfOutput.ts'

export function validOptions(options: Options, watermark: boolean) {
  if (!options || !['suffix', 'overwrite'].includes(options.outputMode) ||
    typeof options.suffix !== 'string' || options.suffix.length > 128 || Array.from(options.suffix).some(c => c.charCodeAt(0) < 32) ||
    (options.outputMode === 'suffix' && !sanitizeSuffix(options.suffix)) ||
    (options.outputDir !== undefined && typeof options.outputDir !== 'string')) return false
  if (!watermark) return !('watermark' in options)
  const { watermark: mark, layout, pageRange, customPages, editable } = options as WatermarkOptions
  if (!mark || !layout || !['all', 'odd', 'even', 'custom'].includes(pageRange)
      || typeof editable !== 'boolean' || typeof customPages !== 'string' || customPages.length > 2048
      || !['center', 'position', 'tile', 'custom'].includes(layout.mode)) return false
  if (pageRange === 'custom' && (!customPages.trim() ||
      customPages.trim().split(/[,，\s]+/).some(token => !/^[1-9]\d{0,6}(-[1-9]\d{0,6})?$/.test(token)))) return false
  if (layout.mode === 'tile' && ![layout.rows, layout.cols].every(n => n && Number.isInteger(n) && n >= 1 && n <= 8)) return false
  if (layout.mode === 'custom' && ![layout.xPct, layout.yPct].every(n => n != null && n >= 0 && n <= 1 && Number.isFinite(n))) return false
  if (layout.mode === 'position' && !['left','right','top','bottom','top-left','top-right','bottom-left','bottom-right','center'].includes(layout.position ?? '')) return false
  if (typeof mark.dataUrl !== 'string' || mark.dataUrl.length > 32_000_000 ||
      !mark.dataUrl.startsWith('data:image/png;base64,') || typeof mark.label !== 'string' || mark.label.length > 4096 ||
      ![mark.widthPt, mark.heightPt, mark.rotation, mark.opacity].every(Number.isFinite) ||
      mark.widthPt <= 0 || mark.heightPt <= 0 || mark.widthPt > 50000 || mark.heightPt > 50000 ||
      mark.opacity < 0 || mark.opacity > 1 || Math.abs(mark.rotation) > 180) return false
  const head = Buffer.from(mark.dataUrl.slice(22, 54), 'base64')
  if (head.length !== 24 || head.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return false
  const area = head.readUInt32BE(16) * head.readUInt32BE(20)
  return area > 0 && area <= 32_000_000
}
