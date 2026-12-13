import { extentOf, shelfShape, type ShelfShape } from '@/pages/shelf/mapGeometry'
import type { ShelfResponse } from '@/types/scan/shelf'

type Point = { x: number; y: number }
export const ROOM_WIDTH = 320
export const ROOM_HEIGHT = 154
const rise = 0.39
const point = (x: number, y: number) => ({ x, y })
const shift = (p: Point, x: number, y: number) => point(p.x + x, p.y + y)
const mix = (a: Point, b: Point, t: number) => point(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
const rounded = Math.round

// First fit the registered footprints to a single room. The camera uses a separate
// strip beyond their bounds so that its path never cuts through a bookcase.
export function layoutRoom(registered: readonly ShelfResponse[], zone: string, floorNo: number | null) {
  const units = registered.flatMap((shelf) => {
    if (!shelf.active || shelf.zone !== zone || shelf.floorNo !== floorNo) return []
    const shape = shelfShape(shelf)
    return shape ? [{ ...shape, id: shelf.id, code: shelf.shelfCode }] : []
  })
  if (!units.length) return
  return projectRoom(units)
}

/** 서가 탭에서는 해당 회차에 표시할 서가를 이미 골랐으므로 같은 투영만 적용한다. */
export function projectRoom(units: readonly (ShelfShape & { id: number; code: string })[]) {
  const limits = units.map((u) => ({ ...extentOf(u), x: u.cx, y: u.cy }))
  const minX = Math.min(...limits.map((p) => p.x - p.width / 2)),
    minY = Math.min(...limits.map((p) => p.y - p.height / 2))
  const dx = Math.max(...limits.map((p) => p.x + p.width / 2)) - minX
  const dy = Math.max(...limits.map((p) => p.y + p.height / 2)) - minY
  const k = 193 / Math.max(dx + dy, 210)
  const sx = dx * k + 43,
    sy = dy * k + 43
  const ox = ROOM_WIDTH / 2 + (sy - sx) / 2,
    oy = 85 - ((sx + sy) * rise) / 2
  const project = (x: number, y: number) => point(ox + x - y, oy + (x + y) * rise)
  const h = Math.min(33, Math.max(12, k * 63))
  const shelves = units
    .map((u) => {
      const r = (u.rotation * Math.PI) / 180,
        c = Math.cos(r),
        s = Math.sin(r)
      const x = (u.cx - minX) * k + 14,
        y = (u.cy - minY) * k + 14
      const halfWidth = (u.width * k) / 2
      const halfDepth = (u.depth * k) / 2
      const corners = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([i, j]) => project(x + i * halfWidth * c - j * halfDepth * s, y + i * halfWidth * s + j * halfDepth * c))
      // Keep the footprint in floor coordinates so the librarian can avoid the same rotated shelves we draw.
      const footprint = { x, y, halfWidth, halfDepth, cos: c, sin: s }
      return { ...u, center: project(x, y), corners, footprint }
    })
    .sort((a, b) => a.center.y - b.center.y)
  const labels = shelves.map((u) => ({
    id: u.id,
    code: u.code,
    x: (u.center.x / ROOM_WIDTH) * 100,
    y: ((u.center.y - h + 2) / ROOM_HEIGHT) * 100,
  }))
  // Leave out labels when the room is too dense for legible text.
  const fits = labels.every(
    (p, i) =>
      p.y > 10 &&
      p.code.length <= 7 &&
      labels.slice(0, i).every((q) => Math.abs(q.x - p.x) > 12 || Math.abs(q.y - p.y) > 10),
  )
  return { shelves, h, project, sx, sy, anchors: labels, labels: fits ? labels : [] }
}
export type Layout = NonNullable<ReturnType<typeof layoutRoom>>

function painter(g: CanvasRenderingContext2D) {
  function box(x: number, y: number, w: number, h: number, color: string) {
    g.fillStyle = color
    g.fillRect(rounded(x), rounded(y), rounded(w), rounded(h))
  }
  function line(a: Point, b: Point, color: string, size = 1) {
    const n = Math.ceil(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), 1))
    g.fillStyle = color
    for (let i = 0; i <= n; i++) {
      const p = mix(a, b, i / n)
      g.fillRect(rounded(p.x), rounded(p.y), size, size)
    }
  }
  // Integer scan lines keep thin edges crisp even for rotated shelves.
  function fill(poly: Point[], color: string) {
    const ys = poly.map((p) => p.y)
    for (let y = Math.ceil(Math.min(...ys)); y < Math.max(...ys); y++) {
      const hits: number[] = []
      poly.forEach((a, i) => {
        const b = poly[(i + 1) % poly.length]
        if (a.y <= y !== b.y <= y) hits.push(a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y))
      })
      if (hits.length) box(Math.min(...hits), y, Math.max(...hits) - Math.min(...hits) + 1, 1, color)
    }
  }
  function edge(poly: Point[], color: string) {
    poly.forEach((p, i) => line(p, poly[(i + 1) % poly.length], color))
  }
  return { box, line, fill, edge }
}

function paintRoom(layout: Layout) {
  const layer = document.createElement('canvas')
  layer.width = ROOM_WIDTH
  layer.height = ROOM_HEIGHT
  const context = layer.getContext('2d')
  if (!context) return
  const { box, line, fill, edge } = painter(context)
  const { sx, sy, project: P, shelves, h } = layout
  let seed = 415
  const rnd = (max: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 4294967296) * max)
  }
  const ink = '#563633',
    wood = '#9a5030',
    trim = '#e9934e'
  const floor = [P(0, 0), P(sx, 0), P(sx, sy), P(0, sy)]
  const lift = (ps: Point[], n: number) => ps.map((p) => shift(p, 0, -n))
  const face = (a: Point, b: Point, base: number, top: number, color: string) => {
    fill([shift(a, 0, -base), shift(b, 0, -base), shift(b, 0, -top), shift(a, 0, -top)], color)
  }
  fill(
    floor.map((p) => shift(p, 1, 10)),
    '#20365512',
  )
  fill(
    floor.map((p) => shift(p, 0, 7)),
    '#2036551a',
  )
  for (const i of [1, 2]) {
    const a = floor[i],
      b = floor[i + 1]
    face(a, b, -6, 1, ink)
    face(a, b, -4, 0, i === 1 ? '#af643b' : '#cb8047')
    line(shift(a, 0, 1), shift(b, 0, 1), '#ffcf87')
  }
  fill(floor, '#dda065')
  const boards = ['#f3c58d', '#efbc83', '#f5c995', '#efbc84', '#ffda9f']
  for (let i = 0; i < sy; i += 9) {
    const d = Math.min(sy, i + 8)
    for (let j = i % 2 ? -26 : 0; j < sx; j += 46) {
      const a = Math.max(j, 0),
        b = Math.min(sx, j + 45)
      fill([P(a, i), P(b, i), P(b, d), P(a, d)], boards[rnd(boards.length)])
      if (b > a + 12) line(P(a + 3, i + 3), P(a + 11, i + 3), '#ffdfac')
    }
  }
  edge(floor, '#ad6438')
  // Back trim and a row of lit arched windows. No extra shelves or desks.
  function wall(len: number, left: boolean) {
    const xy = (a: number, z = 0) => shift(left ? P(0, a) : P(a, 0), 0, -z)
    const a = xy(0),
      b = xy(len)
    face(a, b, 0, 23, ink)
    face(a, b, 2, 21, left ? '#e0a364' : '#cd8953')
    for (const z of [1, 3, 20, 22]) line(xy(0, z), xy(len, z), z % 2 ? '#814734' : '#ffcf77')
    const n = Math.max(1, Math.floor(len / 28))
    for (let i = 0; i < n; i++) {
      const l = ((i + 0.5) * len) / n
      const span = Math.floor((len / n) * 0.36)
      for (let j = -span; j <= span; j++) {
        const h = 17 - Math.floor(5 * (1 - Math.sqrt(1 - (j / span) ** 2)))
        const at = xy(l + j)
        box(at.x, at.y - h, 1, h - 4, ink)
        if (Math.abs(j) >= span - 1) continue
        box(at.x, at.y - h + 1, 1, h - 6, '#fff5bf')
        box(at.x, at.y - h + 1, 1, Math.max(0, h - 10), left ? '#91d2d2' : '#b0dccc')
        box(at.x, at.y - 6 - rnd(3), 1, 2, '#abca76')
        if (!j) box(at.x, at.y - h, 1, h - 5, wood)
      }
      line(xy(l - span, 10), xy(l + span, 10), '#ac6a39')
      line(xy(l - span, 4), xy(l + span, 4), '#ffd391', 2)
      if (left) fill([P(0, l - span), P(0, l + span), P(sx * 0.53, l + span), P(sx * 0.53, l - span)], '#fff7ba4d')
    }
    for (const s of [0, len]) {
      const v = xy(s)
      box(v.x - 2, v.y - 24, 5, 25, ink)
      box(v.x - 1, v.y - 23, 3, 24, wood)
      box(v.x - 1, v.y - 22, 1, 21, trim)
      box(v.x - 3, v.y - 25, 7, 3, ink)
      box(v.x - 2, v.y - 25, 5, 2, '#e5a859')
      for (let i = 0; i < 7; i++) {
        const x = v.x - 6 + i * 2
        const height = 3 + rnd(7) + (i % 3) * 2
        const start = v.y - 26 + rnd(4) - 1
        box(x, start, 1, height, '#355e4d')
        for (let d = 0; d < height; d += 3) {
          box(x - 1, start + d, 3, 3, '#366843')
          box(x, start - 1 + d, 3, 2, ['#63934b', '#8fa843', '#b4cb60'][rnd(3)])
        }
      }
    }
  }
  wall(sx, false)
  wall(sy, true)
  const covers = ['#c45440', '#258983', '#4680a4', '#df963c', '#977298', '#55764b', '#9b3943', '#24496a', '#d4a775']
  for (const { corners } of shelves) {
    fill(
      corners.map((p) => shift(p, 2, 3)),
      '#5d321f4d',
    )
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % 4]
      if (b.x >= a.x) return
      const n = a.x - b.x
      face(a, b, 0, h, ink)
      const rows = Math.max(1, rounded(h / 10))
      for (let row = 0; row < rows; row++) {
        const base = 1 + (row * (h - 2)) / rows
        const height = (h - 2) / rows
        for (let j = 2; j < n - 2; ) {
          const w = Math.min(n - 1 - j, 2 + rnd(3))
          const l = mix(a, b, j / n),
            r = mix(a, b, (j + w - 1) / n)
          const high = base + height - 1 - rnd(3)
          face(l, r, base + 1, high, covers[rnd(covers.length)])
          line(shift(l, 0, -base - 2), shift(r, 0, -base - 2), '#ffdf90')
          box(l.x, l.y - high + 1, 1, Math.max(1, high - base - 3), '#ffffff47')
          j += w
        }
        line(shift(a, 0, -base), shift(b, 0, -base), trim)
      }
      if (b.y < a.y) face(a, b, 0, h, '#45183033')
      for (const p of [a, b]) {
        box(p.x - 1, p.y - h, 3, h, ink)
        box(p.x, p.y - h, 1, h - 1, '#c27238')
      }
    })
    const top = lift(corners, h)
    fill(top, '#e8a15c')
    for (let j = 1; j < 5; j++)
      line(mix(top[0], top[1], j / 5), mix(top[3], top[2], j / 5), j % 2 ? '#ffcc814d' : '#bc6c3655')
    // Walnut rails and brass edge highlights on the top board.
    for (let j = 0; j < 4; j++) {
      const a = top[j],
        b = top[(j + 1) % 4]
      line(mix(a, top[(j + 3) % 4], 0.08), mix(b, top[(j + 2) % 4], 0.08), '#9a492b66')
    }
    edge(top, ink)
    for (let j = 0; j < 4; j++) {
      const a = top[j],
        b = top[(j + 1) % 4]
      if (a.x > b.x) line(shift(a, 0, 1), shift(b, 0, 1), '#ffcf78')
    }
  }
  return layer
}

export function renderRoom(canvas: HTMLCanvasElement, layout: Layout, waiting: boolean) {
  const layer = paintRoom(layout)
  const ctx = canvas.getContext('2d')
  if (!ctx || !layer) return
  ctx.clearRect(0, 0, ROOM_WIDTH, ROOM_HEIGHT)
  ctx.drawImage(layer, 0, 0)
  if (!waiting) return
  const { box, line, fill } = painter(ctx)
  const { sx, sy, project: P } = layout
  const lowMotion = matchMedia('(prefers-reduced-motion: reduce)')
  let frame = 0,
    last = -100
  const start = performance.now()
  const draw = (t: number) => {
    ctx.clearRect(0, 0, ROOM_WIDTH, ROOM_HEIGHT)
    ctx.drawImage(layer, 0, 0)
    // A waiting illustration only. No shelf is marked scanned by this loop.
    const progress = (0.5 - 0.5 * Math.cos(t * 0.00056)) * 0.86 + 0.07
    const dist = (sx + sy - 30) * progress
    const d = Math.min(sx - 15, dist),
      e = Math.min(sy - 15, sx + sy - 30 - dist)
    const at = P(d + 5, e + 5)
    const x = rounded(at.x),
      y = rounded(at.y)
    const p = (a: number, b: number) => point(x + a, y + b)
    const ink = '#1c3248'
    const right = dist < sx - 15
    const lens = right ? 1 : -1
    const turn = Math.min(1, Math.max(0, (dist - sx + 31) / 32))
    const target = mix(P(d + 10, e - 32), P(d - 32, e + 10), turn)
    const top = shift(target, 0, -21 + Math.sin(t * 0.003) * 5)
    const bottom = shift(target, 0, -2 + Math.sin(t * 0.003) * 3)
    fill([p(2 * lens, -17), top, bottom], '#15deff44')
    line(top, bottom, '#3ddddd', 2)
    line(top, bottom, '#d7fffa')
    box(x - 9, y - 2, 18, 4, '#643b3350')
    box(x - 6, y, 13, 3, '#643b3355')
    for (const i of [-1, 0, 1]) {
      line(p(-1, -12), p(i * 6 - 1, i ? 0 : 2), ink, 2)
      line(p(0, -11), p(i * 6, i ? -2 : 0), '#668594')
      box(x + i * 6 - 2, y + (i ? -2 : 0), 4, 4, ink)
      box(x + i * 6, y + (i ? -1 : 1), 1, 1, '#bbcfcd')
    }
    box(x - 3, y - 15, 7, 5, ink)
    box(x - 4, y - 25, 7, 6, ink)
    box(x - 3, y - 24, 5, 2, '#90a9bd')
    box(x + (lens > 0 ? 5 : -11), y - 21, 7, 7, ink)
    box(x + lens * 10, y - 20, 2, 5, '#60ffff')
    box(x - 8, y - 22, 17, 11, ink)
    box(x - 7, y - 21, 15, 9, '#42637c')
    box(x - 7, y - 21, 15, 2, '#94adbd')
    const screen = x - 5 - 2 * lens
    box(screen, y - 20, 12, 9, ink)
    box(screen + 1, y - 19, 10, 6, '#059cbb')
    box(screen + 2, y - 18, 7, 3, '#75fff1')
    box(x + 5 * lens, y - 18, 2, 2, Math.floor(t / 950) % 2 ? '#ff865c' : '#ffe587')
  }
  function tick(t: number) {
    if (t - last >= 1000 / 24) {
      draw(t - start + 2400)
      last = t
    }
    frame = requestAnimationFrame(tick)
  }
  function update() {
    cancelAnimationFrame(frame)
    if (lowMotion.matches) draw(1350)
    else if (!document.hidden) frame = requestAnimationFrame(tick)
  }
  update()
  lowMotion.addEventListener('change', update)
  document.addEventListener('visibilitychange', update)
  return () => {
    cancelAnimationFrame(frame)
    lowMotion.removeEventListener('change', update)
    document.removeEventListener('visibilitychange', update)
  }
}
