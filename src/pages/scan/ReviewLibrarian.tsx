import { useLayoutEffect, useMemo, useRef } from 'react'
import { ROOM_WIDTH, type Layout } from './roomPixels'
import { reviewWalk } from './reviewWalk'

// The camera uses the two front aisles. Keep the librarian there, clear of the
// labels and as close to the middle of the open floor as this layout permits.
function findAisle({ sx, sy, project, shelves, h }: Layout) {
  const bounds = shelves.map(({ corners }) => ({
    left: Math.min(...corners.map((p) => p.x)),
    right: Math.max(...corners.map((p) => p.x)),
    top: Math.min(...corners.map((p) => p.y)) - h,
    bottom: Math.max(...corners.map((p) => p.y)),
  }))
  const options = []
  for (let n = 0; n <= 18; n++) {
    const f = n / 18
    options.push(project(sx - 10 - f * (sx - 24), sy - 10), project(sx - 10, sy - 10 - f * (sy - 24)))
  }
  function cost({ x, y }: { x: number; y: number }) {
    let penalty = Math.abs(x - ROOM_WIDTH / 2) + Math.abs(y - 110) * 0.45
    for (const b of bounds) {
      const overlapX = Math.max(0, Math.min(x + 12, b.right) - Math.max(x - 12, b.left))
      const overlapY = Math.max(0, Math.min(y, b.bottom) - Math.max(y - 36, b.top))
      penalty += overlapX * overlapY
    }
    return penalty
  }
  return options.map((point) => ({ ...point, cost: cost(point) })).sort((a, b) => a.cost - b.cost)[0]
}

const ink = '#2b2132',
  hair = '#513046',
  warm = '#784034',
  glow = '#a95b3e'
const face = '#ffce96',
  blush = '#ec9166',
  light = '#fff4ce',
  white = '#fffdfa'
const teal = '#137767',
  mint = '#37b394',
  deep = '#164054',
  gold = '#ffbf40'
const palette: Record<string, string> = {
  '#': ink,
  d: hair,
  b: warm,
  h: glow,
  s: face,
  a: blush,
  c: light,
  w: white,
  g: teal,
  m: mint,
  n: deep,
  y: gold,
}

// Origin is the feet. The head and writing hand have their own frames.
const head = [
  '...#####..............',
  '..#bhhbb#.............',
  '.#bhbbdbd#............',
  '.#bbddddd######.......',
  '.#ddgmm##bhhhbb##.....',
  '..#mgg#bhhbbbbhbb#....',
  '..###bhhbbbbbbbbdb#...',
  '..#dbbbbbddbbdddbd#...',
  '.#dbbbdddaa##aaaddd#..',
  '.#dbhddasssssssaa#d#..',
  '.#ddyydasssssssssa##..',
  '.#dyyy#######.######..',
  '.#ddyd#wwccc###wccc#..',
  '.#da###wcccc#s#cccc#..',
  '.#ss#a#ccccc#s#cccc#..',
  '.#dasaa#####sss####a#.',
  '.#dydaasssasssssss##..',
  '..##dd#assss##sss#....',
  '...####daasssssa#.....',
  '.......#########......',
]

const body = [
  '......##########......',
  '.....#wcgnaccngc#.....',
  '....#wwcmgwwgmcwc#....',
  '....#wwcgyggygcwc#....',
  '...#wwwcmmmgmmncc#....',
  '...#cccngmgmgmncc#....',
  '....###ngmggmgn###....',
  '.....#gggggggggn#.....',
  '.....#gwwwgggggn#.....',
  '.....#gynnnggggn#.....',
  '.....#ngggggggnn#.....',
  '.....############.....',
]
const feet = [
  '......#nnn#.#nnn#.....',
  '......#ndd#.#ndd#.....',
  '......#bbb###bbb##....',
  '......#bhbb##bhbb#....',
  '......############....',
]

function drawLibrarian(ctx: CanvasRenderingContext2D, nod: number, blink: boolean, pen: number, stride = 0) {
  const box = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  const sprite = (rows: string[], y: number) => {
    rows.forEach((row, j) =>
      [...row].forEach((c, i) => {
        if (palette[c]) box(2 + i, y + j, 1, 1, palette[c])
      }),
    )
  }
  ctx.clearRect(0, 0, WIDTH, HEIGHT)
  box(3, 35, 20, 3, '#6029123b')
  box(6, 34, 15, 5, '#60291238')
  if (stride) {
    for (const side of [-1, 1]) {
      const x = side < 0 ? 6 : 16
      const lift = side === stride ? 2 : 0
      box(x, 30 - lift, 5, 6, ink)
      box(x + 1, 31 - lift, 3, 3, deep)
      box(x, 34 - lift, 7, 4, ink)
      box(x + 1, 35 - lift, 5, 2, warm)
      box(x + 2, 35 - lift, 2, 1, glow)
    }
  } else sprite(feet, 32)
  ctx.save()
  if (stride) ctx.translate(0, -1)
  sprite(body, 21)
  sprite(head, 3 + nod)
  for (const x of [11, 18]) {
    box(x, 17 + nod, 2, 1, ink)
    if (!blink) box(x, 15 + nod, 2, 2, ink)
  }
  box(14, 23, 10, 12, ink)
  box(15, 24, 8, 10, '#bd642e')
  box(16, 25, 6, 8, light)
  box(17, 22, 4, 3, ink)
  box(18, 23, 2, 1, '#b6c7c4')
  for (const y of [26, 28, 30]) box(17, y, 4, 1, '#977970')
  box(22, 28, 4, 5, ink)
  box(22, 29, 3, 3, blush)
  box(22, 29, 3, 2, face)
  // Pencil and hand.
  const x = pen === 1 ? 1 : 0,
    y = pen === 2 ? 1 : 0
  for (let i = 0; i < 8; i++) {
    box(9 + i + x, 23 + i + y, 3, 3, ink)
    box(9 + i + x, 24 + i + y, 2, 1, i === 0 ? '#ec7256' : gold)
  }
  box(8 + x, 27 + y, 6, 5, ink)
  box(9 + x, 28 + y, 4, 3, blush)
  box(9 + x, 28 + y, 4, 2, face)
  ctx.restore()
}

const NOTE_DURATION = 1850
const WALK_SPEED = 21 // pixels per second on the room canvas
const STRIDE = [0, 1, 0, -1]
const WIDTH = 26
const HEIGHT = 40

type ActorProps = { layout: Layout; alerts: readonly { id: number }[] }

export default function ReviewLibrarian({ layout, alerts }: ActorProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  // Counts and focus can change while the same shelves still need review.
  const ids = alerts
    .map((a) => a.id)
    .sort((a, b) => a - b)
    .join(',')
  const route = useMemo(() => reviewWalk(layout, ids ? ids.split(',').map(Number) : []), [layout, ids])
  const spot = useMemo(() => route[0] ?? findAisle(layout), [layout, route])
  useLayoutEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let timer = 0,
      index = 0,
      direction = 1,
      progress = 0
    let facing = route.length > 1 ? route[1].x < spot.x : spot.x > ROOM_WIDTH / 2 + 2
    let previous = 0,
      resting = route.length > 1 ? 350 : NOTE_DURATION,
      steps = 0
    let pose = ''
    const display = (x: number, y: number, nod = 0, blink = false, pen = 0, stride = 0) => {
      const dx = ((Math.round(x) - WIDTH / 2) / WIDTH) * 100
      const dy = ((Math.round(y) - (HEIGHT - 4)) / HEIGHT) * 100
      canvas.style.transform = 'translate(' + dx + '%,' + dy + '%) scaleX(' + (facing ? -1 : 1) + ')'
      const key = [nod, blink, pen, stride].join()
      if (key === pose) return
      pose = key
      drawLibrarian(ctx, nod, blink, pen, stride)
    }
    const tick = () => {
      const now = performance.now()
      const dt = Math.min(80, now - previous)
      previous = now
      const a = route[index] ?? spot
      if (route.length < 2 || resting > 0) {
        const elapsed = NOTE_DURATION - resting
        const nod = elapsed > 380 && elapsed < 1500
        const pen = elapsed > 600 && elapsed < 1320 ? 1 + (Math.floor(elapsed / 175) % 2) : 0
        display(a.x, a.y, Number(nod), elapsed > 380 && elapsed < 520, pen)
        resting = Math.max(0, resting - dt)
        if (!resting && route.length < 2) return
      } else {
        const b = route[index + direction]
        const length = Math.hypot(b.x - a.x, b.y - a.y)
        const delta = Math.min((dt * WALK_SPEED) / 1000, length - progress)
        progress += delta
        steps += delta
        if (Math.abs(b.x - a.x) > 1) facing = b.x < a.x
        const f = progress / length
        display(
          a.x + (b.x - a.x) * f,
          a.y + (b.y - a.y) * f,
          0,
          false,
          0,
          STRIDE[Math.floor(steps / 3.5) % STRIDE.length],
        )
        if (progress >= length) {
          index += direction
          progress = 0
          if (index === 0 || index === route.length - 1) direction = -direction
          if (b.shelfId !== undefined) {
            resting = NOTE_DURATION
            const shelf = layout.shelves.find((s) => s.id === b.shelfId)
            if (shelf && Math.abs(shelf.center.x - b.x) > 3) facing = b.x > shelf.center.x
          }
        }
      }
      timer = window.setTimeout(tick, 40)
    }
    const resume = () => {
      window.clearTimeout(timer)
      if (motion.matches) {
        display(spot.x, spot.y)
      } else if (!document.hidden) {
        previous = performance.now()
        tick()
      }
    }
    resume()
    motion.addEventListener('change', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.clearTimeout(timer)
      motion.removeEventListener('change', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [layout, route, spot])

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className="room-librarian"
      width={WIDTH}
      height={HEIGHT}
      style={{ width: (WIDTH / ROOM_WIDTH) * 100 + '%' }}
    />
  )
}
