import { useEffect, useRef, useState } from 'react'
import { MAP_TILES } from '../../config/endpoints'
import type { StationId } from '../../config/stations'
import { escHtml, LATE_CENTER, marginColor, type LrSnap } from './logic'
import 'leaflet/dist/leaflet.css'

export function LateRtsMap({ snap, mode, station, selected, onSelect }: {
  snap: LrSnap | null
  mode: 'pre' | 'live'
  station: StationId
  selected: string | null
  onSelect: (code: string) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const mapRef = useRef<import('leaflet').Map | null>(null)
  const fitted = useRef('')
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(0)
  const onSelectRef = useRef(onSelect)
  useEffect(() => { onSelectRef.current = onSelect }, [onSelect])

  useEffect(() => {
    let dead = false
    setFailed(false)
    void (async () => {
      try {
        const L = await import('leaflet')
        if (dead || !host.current || mapRef.current) return
        const map = L.map(host.current, { zoomControl: true, scrollWheelZoom: true, wheelPxPerZoomLevel: 90, wheelDebounceTime: 30, touchZoom: true, dragging: true, zoomSnap: 0.25 })
        L.tileLayer(MAP_TILES.lateRts, { maxZoom: 18, attribution: MAP_TILES.attribution }).addTo(map)
        map.setView(LATE_CENTER[station], 9)
        mapRef.current = map
        if (!dead) setReady((n) => n + 1)
      } catch {
        if (!dead) setFailed(true)
      }
    })()
    return () => {
      dead = true
      mapRef.current?.remove()
      mapRef.current = null
      fitted.current = ''
    }
  }, [station])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !snap) return
    let dead = false
    void (async () => {
      const L = await import('leaflet')
      if (dead || mapRef.current !== map) return
      map.eachLayer((layer) => {
        if (!(layer instanceof L.TileLayer)) map.removeLayer(layer)
      })
      const pts: [number, number][] = []
      for (const zone of snap.zones ?? []) {
        const color = zone.sev === 2 ? '#C8102E' : '#D97706'
        L.circle([zone.center.lat, zone.center.lng], { radius: zone.radiusMi * 1609, color, weight: 3, dashArray: zone.sev === 2 ? undefined : '10 6', fillColor: color, fillOpacity: 0.08, interactive: false }).addTo(map)
        const lat = zone.center.lat + zone.radiusMi / 69 * 0.72
        const lng = zone.center.lng + zone.radiusMi / (69 * Math.cos(zone.center.lat * Math.PI / 180)) * 0.72
        L.marker([lat, lng], { icon: L.divIcon({ className: 'lr-divicon', html: `<div class="lr-zb" style="background:${color}">${zone.n ?? ''}</div>`, iconSize: [24, 24], iconAnchor: [12, 12] }), interactive: false, zIndexOffset: 1000 }).addTo(map)
      }
      const routes = snap.routes.slice().sort((a, b) => (b.margin == null ? 999 : b.margin) - (a.margin == null ? 999 : a.margin))
      for (const route of routes) {
        const p = mode === 'live' && route.pos ? route.pos : route
        if (p.lat == null || p.lng == null) continue
        pts.push([p.lat, p.lng])
        const small = !!route.addon
        const sz = small ? 18 : 28
        const color = route.addon ? '#8a8a8a' : (route.risk === 'done' ? '#9CA3AF' : marginColor(route.margin))
        const html = `<div class="lr-pin${small ? ' small' : ''}${route.code === selected ? ' sel' : ''}" style="background:${color}">${escHtml(String(route.code).replace(/^CX/, ''))}${route.nurseryLevel ? '<span class="n">N</span>' : ''}</div>`
        const marker = L.marker([p.lat, p.lng], {
          icon: L.divIcon({ className: 'lr-divicon', html, iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2] }),
          title: `${route.code}${route.driver ? ` · ${route.driver}` : ''}`,
          zIndexOffset: route.code === selected ? 2000 : 0,
          keyboard: true,
        })
        marker.on('click', () => onSelectRef.current(route.code))
        marker.addTo(map)
      }
      const key = station + mode
      if (pts.length && fitted.current !== key) {
        map.fitBounds(pts, { padding: [30, 30] })
        fitted.current = key
      }
      setTimeout(() => map.invalidateSize(), 60)
    })()
    return () => { dead = true }
  }, [snap, mode, selected, station, ready])

  return (
    <div className="map-frame relative min-h-[380px] overflow-hidden rounded-xl border border-[var(--br-line)] bg-white lg:flex lg:min-h-0 lg:flex-1 lg:flex-col">
      <div ref={host} className="h-[560px] lg:h-auto lg:min-h-0 lg:flex-1" />
      {failed ? <p className="p-5 text-sm">The map could not load. The list below still works.</p> : null}
    </div>
  )
}
