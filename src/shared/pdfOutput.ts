export function sanitizeSuffix(raw: string): string {
  const cleaned = raw.trim().replace(/[\\/:*?"<>|]/g, '')
  if (!cleaned) return ''
  return cleaned.startsWith('-') || cleaned.startsWith('_') ? cleaned : `-${cleaned}`
}
