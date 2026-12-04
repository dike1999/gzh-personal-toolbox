import type { VirtualPrintModel } from '../useVirtualPrint'

interface NotificationBarProps {
  vm: VirtualPrintModel
}

export default function NotificationBar({ vm }: NotificationBarProps) {
  if (vm.failure) {
    return (
      <div className="status-bar is-error">
        <span className="status-text">{vm.failure.message}</span>
      </div>
    )
  }

  if (vm.notice && !vm.batch) {
    return (
      <div className="status-bar is-info">
        <span className="status-text">{vm.notice}</span>
      </div>
    )
  }

  return null
}
