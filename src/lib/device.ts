interface NavigatorWithMemory extends Navigator {
  deviceMemory?: number
}

export function shouldUseConservativeOcr(): boolean {
  if (typeof navigator === 'undefined') return false
  const cores = navigator.hardwareConcurrency || 0
  const memory = (navigator as NavigatorWithMemory).deviceMemory ?? 0
  if ((cores > 0 && cores <= 4) || (memory > 0 && memory <= 4)) return true
  return /Windows/i.test(navigator.userAgent || '')
}
