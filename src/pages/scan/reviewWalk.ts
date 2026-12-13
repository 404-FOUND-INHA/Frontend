import type { Layout } from './roomPixels'

type Point = { x: number; y: number }
type Stop = Point & { shelfId?: number }
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

// Work on the floor, before the isometric projection. Expanding each footprint
// in its own axes keeps the feet clear of rotated shelves, too.
function aisles({ project, sx, sy, shelves }: Layout) {
  const clearance = 9
  const obstacles = shelves.map(({ footprint }) => {
    const { x, y, halfWidth, halfDepth, cos, sin } = footprint
    return (px: number, py: number) => {
      const dx = px - x,
        dy = py - y
      return (
        Math.abs(dx * cos + dy * sin) < halfWidth + clearance && Math.abs(dy * cos - dx * sin) < halfDepth + clearance
      )
    }
  })
  const clear = (x: number, y: number) => !obstacles.some((blocked) => blocked(x, y))
  const step = 4
  const cols = Math.floor((sx - 2 * clearance) / step) + 1,
    rows = Math.floor((sy - 2 * clearance) / step) + 1
  const points = Array.from({ length: cols * rows }, (_, i) => ({
    x: clearance + (i % cols) * step,
    y: clearance + Math.floor(i / cols) * step,
  }))
  const free = points.map(({ x, y }) => clear(x, y))
  const screen = points.map(({ x, y }) => project(x, y))

  // Flood from the front aisle, so every chosen stop is reachable.
  function flood(from: number) {
    const via = new Int32Array(points.length).fill(-1)
    via[from] = from
    const queue = [from]
    for (let i = 0; i < queue.length; i++) {
      const p = queue[i]
      for (const n of [p - 1, p + 1, p - cols, p + cols]) {
        if (!free[n] || via[n] !== -1 || Math.abs(points[n].x - points[p].x) > step) continue
        via[n] = p
        queue.push(n)
      }
    }
    return via
  }
  const reachable = flood(points.length - 1)
  function nearest(target: Point, previous: number) {
    let best = -1,
      score = Infinity
    for (const [i, p] of screen.entries()) {
      if (reachable[i] < 0 || i === previous) continue
      const d = distance(p, target)
      if (d < score) {
        best = i
        score = d
      }
    }
    return best
  }

  // Shorten stair steps only when the entire shortcut is in a clear aisle.
  function visible(start: number, end: number) {
    const a = points[start],
      b = points[end]
    const n = Math.ceil(distance(a, b) / 2)
    for (let i = 1; i < n; i++) {
      if (!clear(a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n)) return false
    }
    return true
  }

  function between(start: number, end: number) {
    if (visible(start, end)) return []
    const via = flood(start)
    const path = [end]
    for (let p = end; p !== start; ) {
      p = via[p]
      path.push(p)
    }
    const turns: Point[] = []
    for (let i = path.length - 1; i > 1; ) {
      let j = 0
      while (j < i - 1 && !visible(path[i], path[j])) j++
      if (j > 0) turns.push(screen[path[j]])
      i = j
    }
    return turns
  }
  return { nearest, between, screen }
}

// Offset from the visible face, not the label above the shelf.
function inFront(shelf: Layout['shelves'][number], side: number) {
  const { corners, center } = shelf
  const span = Math.max(...corners.map((p) => Math.abs(p.x - center.x)))
  const x = center.x + side * Math.min(20, span * 0.46)
  let y = center.y
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % 4]
    if (a.x > b.x && x <= a.x && x >= b.x) y = a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x)
  })
  return { x, y: y + 11 }
}

export function reviewWalk(layout: Layout, alertIds: readonly number[]): Stop[] {
  const targets = layout.shelves.filter((s) => alertIds.includes(s.id)).sort((a, b) => a.center.x - b.center.x)
  if (!targets.length) return []
  const { nearest, between, screen } = aisles(layout)
  // For one alert, pace along its face. For several, stop at each in turn.
  const route: Stop[] = []
  let last = -1
  for (const shelf of targets) {
    for (const side of targets.length === 1 ? [-1, 1] : [0]) {
      const index = nearest(inFront(shelf, side), last)
      if (index < 0) continue
      if (last >= 0) route.push(...between(last, index))
      route.push({ ...screen[index], shelfId: shelf.id })
      last = index
    }
  }
  return route
}
