import { useEffect, useRef, useState } from 'react'
import { MAP_TILES } from '../../config/endpoints'
import { dayLabel, md } from '../../lib/time'
import { milesColor, type EdvSnapshot } from './logic'
import { PILL_H, PILL_W, spread } from './spread'
import 'leaflet/dist/leaflet.css'

export function EdvMap({ snap }: { snap: EdvSnapshot }) {
  const host = useRef<HTMLDivElement>(null)
  const [note, setNote] = useState('')

  useEffect(() => {
    const el = host.current
    if (!el) return
    let dead = false
    let map: import('leaflet').Map | null = null
    setNote('')
    void (async () => {
      try {
        const L = await import('leaflet')
        if (dead || !host.current) return
        const stats = snap.stats
        map = L.map(host.current, { zoomSnap: 0.25, scrollWheelZoom: false, attributionControl: true })
        L.tileLayer(MAP_TILES.edv, { maxZoom: 18, attribution: MAP_TILES.attribution }).addTo(map)
        const Legend = L.Control.extend({
          onAdd() {
            const box = document.createElement('div')
            box.className = 'max-w-[240px] rounded-lg bg-white/95 p-2 text-xs shadow'
            box.innerHTML = `<b>${snap.station} BRDZ · ${dayLabel(snap.date)} · EDV routes by planned miles</b><div class="my-1 h-3 rounded" style="background:linear-gradient(90deg,#0060ff,#e00000)"></div><div class="flex justify-between"><span>${stats.lo} mi</span><span>${stats.hi} mi</span></div><div class="mt-1 text-[#3e434e]">${stats.n} EDV (Rivian) routes, labels at each route's center. Gas vans not shown. Lines point to the true spot where a label was moved to stay readable. Miles: ${snap.station === 'DII5' ? 'BRDZ Sendout' : 'Wave Sheet'} ${md(snap.date)}.</div>`
            return box
          },
        })
        new Legend({ position: 'bottomleft' }).addTo(map)
        const layer = L.layerGroup().addTo(map)
        const bounds = L.latLngBounds(snap.routes.map((r) => [r.lat, r.lng]))
        map.fitBounds(bounds, { padding: [60, 70], maxZoom: 12, animate: false })
        const place = () => {
          if (!map) return
          layer.clearLayers()
          const size = map.getSize()
          const routes = snap.routes.slice().sort((a, b) => a.miles - b.miles)
          const pts = routes.map((r) => map!.latLngToContainerPoint([r.lat, r.lng]))
          const placed = spread(pts.map((p) => ({ x: p.x, y: p.y })), size.x, size.y, null)
          el.setAttribute('data-overlaps', String(placed.overlaps))
          el.setAttribute('data-labels', String(placed.labels.length))
          routes.forEach((route, i) => {
            const lab = placed.labels[i]
            if (!lab || !map) return
            const color = milesColor(route.miles, stats.lo, stats.hi)
            const at = map.containerPointToLatLng([lab.x, lab.y])
            if (Math.hypot(lab.x - lab.tx, lab.y - lab.ty) > 6) {
              L.polyline([[route.lat, route.lng], at], { color: '#333', weight: 1.5, interactive: false }).addTo(layer)
              L.circleMarker([route.lat, route.lng], { radius: 3.5, color, fillColor: color, fillOpacity: 1, weight: 0, interactive: false }).addTo(layer)
            }
            const icon = L.divIcon({
              className: '',
              iconSize: [PILL_W, PILL_H],
              iconAnchor: [PILL_W / 2, PILL_H / 2],
              html: `<div class="edv-pill" style="background:${color}" title="${route.code} · ${Math.round(route.miles)} planned mi">${route.code}</div>`,
            })
            L.marker(at, { icon, keyboard: false, zIndexOffset: i * 10 }).addTo(layer)
          })
        }
        map.on('zoomend', place)
        map.on('resize', place)
        place()
      } catch {
        if (!dead) setNote(`The map could not load (map library blocked or offline). Route list: ${snap.routes.map((r) => `${r.code} ${Math.round(r.miles)}`).join(', ')}`)
      }
    })()
    return () => {
      dead = true
      map?.remove()
    }
  }, [snap])

  return (
    <div className="map-frame overflow-hidden rounded-xl border border-[var(--br-line)] bg-white">
      <div ref={host} className="h-[560px] max-sm:h-[460px]" />
      {note ? <p className="p-4 text-sm">{note}</p> : null}
    </div>
  )
}
