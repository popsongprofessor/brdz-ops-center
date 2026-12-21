import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStation } from '../../context/StationContext'
import { pathFromToolHash, type MountedTool } from './catalog'

export function ToolFrame({ tool }: { tool: MountedTool }) {
  const { scope, concrete } = useStation()
  const navigate = useNavigate()
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(960)
  const [overlay, setOverlay] = useState(false)

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return
      if (event.source !== frame.current?.contentWindow) return
      const data = event.data as { type?: string; height?: number; hash?: string; open?: boolean }
      if (data?.type === 'brdz-height' && typeof data.height === 'number' && data.height > 0) {
        setHeight(Math.ceil(data.height) + 8)
      } else if (data?.type === 'brdz-overlay') {
        setOverlay(!!data.open)
        if (data.open && frame.current) {
          const top = frame.current.getBoundingClientRect().top + window.scrollY - 8
          window.scrollTo({ top, behavior: 'smooth' })
        }
      } else if (data?.type === 'brdz-nav' && typeof data.hash === 'string') {
        const next = pathFromToolHash(data.hash)
        if (next && next !== window.location.pathname) navigate(next)
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [navigate])

  const passed = tool.both && scope === 'BOTH' ? 'BOTH' : concrete
  const src = `/tools/${tool.file}?station=${concrete}&scope=${passed}#${tool.hash}`
  const frameHeight = overlay ? Math.max(640, window.innerHeight - 96) : height
  const dark = tool.file === 'drivers.html'

  useEffect(() => {
    const node = frame.current?.contentWindow
    if (!node) return
    const payload = { station: concrete, scope: passed }
    node.postMessage({ type: 'brdz-scope', ...payload }, window.location.origin)
    node.postMessage({ type: 'brdz-station', ...payload }, window.location.origin)
  }, [concrete, passed])

  return (
    <div className={dark ? '-mx-8 -mb-20 max-sm:-mx-4 max-sm:-mb-16 bg-[#0E1422] pb-8 max-sm:pb-4' : '-mx-8 -mb-12 max-sm:-mx-4'} style={dark ? { background: '#0E1422' } : undefined}>
      <iframe
        key={`${tool.file}:${tool.hash}:${passed}:${concrete}`}
        ref={frame}
        title={tool.title}
        src={src}
        allow="clipboard-write"
        className={`block w-full max-w-full border-0 ${dark ? '' : 'bg-[var(--br-bg)]'}`}
        style={dark ? { height: frameHeight, background: '#0E1422' } : { height: frameHeight }}
        onLoad={() => {
          const node = frame.current?.contentWindow
          if (!node) return
          const payload = { station: concrete, scope: passed }
          node.postMessage({ type: 'brdz-scope', ...payload }, window.location.origin)
          node.postMessage({ type: 'brdz-station', ...payload }, window.location.origin)
        }}
      />
    </div>
  )
}
