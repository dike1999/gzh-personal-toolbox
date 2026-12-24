import { useSyncExternalStore } from 'react'
import { isOcrBooting, subscribeOcrBooting } from '../lib/ocrStatus'

export function useOcrBooting(source?: string): boolean {
  return useSyncExternalStore(subscribeOcrBooting, () => isOcrBooting(source))
}
