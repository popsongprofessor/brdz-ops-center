import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { pathFromLegacyHash } from '../lib/hash'

export function HashRedirect() {
  const navigate = useNavigate()
  useEffect(() => {
    function go() {
      const path = pathFromLegacyHash(window.location.hash)
      if (!path) return
      const next = window.location.pathname + window.location.search
      history.replaceState(null, '', next)
      navigate(path, { replace: true })
    }
    go()
    window.addEventListener('hashchange', go)
    return () => window.removeEventListener('hashchange', go)
  }, [navigate])
  return null
}
