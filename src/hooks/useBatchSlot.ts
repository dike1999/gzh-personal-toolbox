import { useState } from 'react'
import type { PdfKind } from '../shared/types'
import { notify } from './useToolTask'

type Status = 'active' | 'waiting' | 'paused' | 'idle'
const queue: BatchSlot[] = []
let owner: BatchSlot | undefined

// One foreground batch at a time. Each PDF batch can use several workers.
function advance() {
  if (owner) return
  owner = queue.shift()
  owner?.activate()
}

class BatchSlot {
  kind?: PdfKind
  state: Status = 'idle'
  private publish: (status: Status) => void
  private wake?: (run: boolean) => void
  private started = false
  constructor(publish: (status: Status) => void, kind?: PdfKind) {
    this.publish = publish
    this.kind = kind
  }
  private update(status: Status) {
    this.state = status
    this.publish(status)
  }
  private releaseOwner() {
    if (owner === this) owner = undefined
    advance()
  }
  private removeFromQueue() {
    const index = queue.indexOf(this)
    if (index >= 0) queue.splice(index, 1)
  }
  activate() {
    this.update('active')
    if (this.started && this.kind) {
      void window.pdfApi.pauseBatch(this.kind, false).catch(() => notify('恢复失败'))
    }
    this.started = true
    this.wake?.(true)
    this.wake = undefined
  }
  enter() {
    this.update('waiting')
    queue.push(this)
    advance()
    return this.checkpoint()
  }
  checkpoint(): Promise<boolean> {
    if (this.state === 'active') return Promise.resolve(true)
    if (this.state === 'paused' || this.state === 'waiting') {
      return new Promise(resolve => { this.wake = resolve })
    }
    return Promise.resolve(false)
  }
  toggle = () => {
    if (this.state === 'paused') {
      if (owner === this) this.activate()
      else {
        this.update('waiting')
        queue.push(this)
        advance()
      }
    } else if (this.state === 'active') {
      this.update('paused')
      if (this.kind) {
        void window.pdfApi.pauseBatch(this.kind, true).then(() => {
          if (this.state === 'paused') this.releaseOwner()
        }).catch(() => { this.update('active'); notify('暂停失败') })
      } else this.releaseOwner()
    }
  }
  finish = () => {
    this.releaseOwner()
    this.removeFromQueue()
    this.started = false
    this.update('idle')
    this.wake?.(false)
    this.wake = undefined
  }
}

export function useBatchSlot(kind?: PdfKind) {
  const [state, setState] = useState<Status>('idle')
  const [slot] = useState(() => new BatchSlot(setState, kind))
  return { slot, controls: { queueState: state, togglePause: slot.toggle } }
}
