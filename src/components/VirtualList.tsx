import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

interface Props<T> {
  items: T[]
  className?: string
  height: number
  active?: number
  children: (item: T, index: number) => ReactNode
}
export default function VirtualList<T>({ items, active = -1, height, children, className }: Props<T>) {
  const list = useRef<HTMLUListElement>(null)
  const [view, setView] = useState({ top: 0, size: 300 })
  useLayoutEffect(() => {
    const el = list.current!
    const update = () => setView({ top: el.scrollTop, size: el.clientHeight })
    const observer = new ResizeObserver(update)
    observer.observe(el)
    el.addEventListener('scroll', update)
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', update)
    }
  }, [])
  useLayoutEffect(() => {
    const el = list.current!
    if (active < 0 || !el.clientHeight) return
    const y = active * height
    if (y < el.scrollTop) el.scrollTop = y
    else if (y + height > el.scrollTop + el.clientHeight) el.scrollTop = y + height - el.clientHeight
  }, [active, height])
  const count = Math.ceil(view.size / height) + 10
  const start = Math.max(0, Math.min(items.length - count, Math.floor(view.top / height) - 5))
  const end = Math.min(items.length, start + count)
  return <ul ref={list} className={className} >
    {start > 0 && <li aria-hidden="true" style={{ height: start * height, padding: 0, border: 0 }} />}
    {items.slice(start, end).map((item, index) => children(item, start + index))}
    {end < items.length && <li aria-hidden="true" style={{ height: (items.length - end) * height, padding: 0, border: 0 }} />}
  </ul>
}
