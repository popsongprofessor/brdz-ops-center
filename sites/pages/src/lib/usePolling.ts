import { useEffect, useRef } from 'react'

/** Re-read while the tab is visible. The callback is read from a ref so the interval stays stable. */
export function usePolling(fn: () => void, ms: number, enabled: boolean) {
  const ref = useRef(fn)
  useEffect(() => { ref.current = fn }, [fn])
  useEffect(() => {
    if (!enabled) return
    const id = window.setInterval(() => {
      if (!document.hidden) ref.current()
    }, ms)
    return () => window.clearInterval(id)
  }, [ms, enabled])
}
