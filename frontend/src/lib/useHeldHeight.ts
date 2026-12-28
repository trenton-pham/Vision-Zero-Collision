import { useEffect, useRef, type CSSProperties } from 'react'

// Keeps an element at its last height while its new content loads, so nothing below it moves.
export function useHeldHeight<T extends HTMLElement>(loading: boolean) {
  const size = useRef<{ width: number; height: number } | undefined>(undefined)
  const held = useRef(loading)
  held.current = loading
  const element = useRef<T | null>(null)
  useEffect(() => {
    const target = element.current
    if (!target) return
    const observer = new ResizeObserver(() => {
      const { width, height } = target.getBoundingClientRect()
      if (!held.current) size.current = { width, height }
      // The text wraps differently at a new width, so the old height no longer fits.
      else if (size.current && size.current.width !== width) {
        size.current = undefined
        target.style.height = ''
        target.style.overflow = ''
      }
    })
    observer.observe(target)
    return () => observer.disconnect()
  })
  const style: CSSProperties | undefined = loading && size.current ? { height: size.current.height, overflow: 'hidden' } : undefined
  return { ref: element, style }
}
