/** Old Squarespace links used hash routes such as `#/dispatch/dvic`. */
export function pathFromLegacyHash(hash: string): string | null {
  if (!hash.startsWith('#/')) return null
  const raw = (hash.slice(1).split('?')[0] ?? '/').trim()
  const path = raw.replace(/\/+$/, '') || '/'
  return path.startsWith('/') ? path : `/${path}`
}
