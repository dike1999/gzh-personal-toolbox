import './EmptyState.css'

interface EmptyStateProps {
  title: string
  description: string
  actionLabel?: string
  onAction?: () => void
}

export default function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  return (
    <div className="empty-state">
      <div className="empty-visual" aria-hidden="true">
        <span className="empty-visual-glow" />
        <span className="empty-sheet">
          <span className="empty-sheet-head" />
          <span className="empty-sheet-line is-wide" />
          <span className="empty-sheet-line" />
          <span className="empty-sheet-line is-short" />
          <span className="empty-sheet-badge">
            <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
              <path d="m2.8 6.2 2 2 4.4-4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </span>
        <span className="empty-spark is-one" />
        <span className="empty-spark is-two" />
      </div>
      <strong className="empty-title">{title}</strong>
      <p className="empty-description">{description}</p>
      {actionLabel && onAction && (
        <button className="empty-action" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  )
}
