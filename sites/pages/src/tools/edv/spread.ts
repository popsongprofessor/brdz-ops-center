/** Label spreading from the live EDV block: 44×19 pills, 4px gap, weak pull back to the point. */
export const PILL_W = 44
export const PILL_H = 19
const GAP = 4

export interface LabelPoint { x: number; y: number; tx: number; ty: number }
export interface AvoidBox { x: number; y: number; w: number; h: number }

export function spread(pts: { x: number; y: number }[], width: number, height: number, avoid: AvoidBox | null): { labels: LabelPoint[]; overlaps: number } {
  const labels: LabelPoint[] = pts.map((p) => ({ x: p.x, y: p.y, tx: p.x, ty: p.y }))
  const minX = 26
  const maxX = width - 26
  const minY = 14
  const maxY = height - 14
  const clamp = (a: LabelPoint) => {
    a.x = Math.max(minX, Math.min(maxX, a.x))
    a.y = Math.max(minY, Math.min(maxY, a.y))
  }
  function sep(a: LabelPoint, b: LabelPoint): boolean {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const ox = PILL_W + GAP - Math.abs(dx)
    const oy = PILL_H + GAP - Math.abs(dy)
    if (ox <= 0 || oy <= 0) return false
    if (ox < oy) {
      const sx = (dx === 0 ? (Math.random() < 0.5 ? -1 : 1) : (dx > 0 ? 1 : -1)) * ox / 2
      a.x -= sx
      b.x += sx
    } else {
      const sy = (dy === 0 ? (Math.random() < 0.5 ? -1 : 1) : (dy > 0 ? 1 : -1)) * oy / 2
      a.y -= sy
      b.y += sy
    }
    return true
  }
  function pushOut(a: LabelPoint) {
    if (!avoid) return
    const inX = a.x > avoid.x - PILL_W / 2 - GAP && a.x < avoid.x + avoid.w + PILL_W / 2 + GAP
    const inY = a.y > avoid.y - PILL_H / 2 - GAP && a.y < avoid.y + avoid.h + PILL_H / 2 + GAP
    if (!(inX && inY)) return
    const dl = a.x - (avoid.x - PILL_W / 2 - GAP)
    const dr = (avoid.x + avoid.w + PILL_W / 2 + GAP) - a.x
    const dt = a.y - (avoid.y - PILL_H / 2 - GAP)
    const db = (avoid.y + avoid.h + PILL_H / 2 + GAP) - a.y
    const m = Math.min(dl, dr, dt, db)
    if (m === dl) a.x -= dl
    else if (m === dr) a.x += dr
    else if (m === dt) a.y -= dt
    else a.y += db
  }
  for (let round = 0; round < 3000; round++) {
    let moved = false
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i]
        const b = labels[j]
        if (a && b && sep(a, b)) moved = true
      }
    }
    for (const label of labels) {
      label.x += (label.tx - label.x) * 0.02
      label.y += (label.ty - label.y) * 0.02
      pushOut(label)
      clamp(label)
    }
    if (!moved && round > 50) break
  }
  for (let pass = 0; pass < 400; pass++) {
    let any = false
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i]
        const b = labels[j]
        if (a && b && sep(a, b)) any = true
      }
    }
    for (const label of labels) {
      pushOut(label)
      clamp(label)
    }
    if (!any) break
  }
  let overlaps = 0
  for (let a = 0; a < labels.length; a++) {
    for (let b = a + 1; b < labels.length; b++) {
      const left = labels[a]
      const right = labels[b]
      if (left && right && Math.abs(left.x - right.x) < PILL_W && Math.abs(left.y - right.y) < PILL_H) overlaps++
    }
  }
  return { labels, overlaps }
}
