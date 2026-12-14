import type { ShelfCapture, SpineRegion } from '@/api/shelfCapture'
import type { BrowseTarget } from '@/pages/shelf/detail/shelfLayout'

/** 사진과 모든 윤곽선에 똑같이 적용할 원본 좌표계의 표시 범위. */
export function captureFrame({ width, height, spines }: Pick<ShelfCapture, 'width' | 'height' | 'spines'>, full: boolean) {
  if (full || !spines.length) return { x: 0, y: 0, width, height }
  const left = Math.min(...spines.map(s => s.bbox.left))
  const top = Math.min(...spines.map(s => s.bbox.top))
  const right = Math.max(...spines.map(s => s.bbox.right))
  const bottom = Math.max(...spines.map(s => s.bbox.bottom))
  const pad = Math.max(right - left, bottom - top) * .06
  const x = Math.max(0, left - pad)
  const y = Math.max(0, top - pad)
  return { x, y, width: Math.min(width, right + pad) - x, height: Math.min(height, bottom + pad) - y }
}

export function outlinePoints({ bbox: { left, top, right, bottom }, polygon }: SpineRegion) {
  const points = polygon && polygon.length >= 3 ? polygon : [[left, top], [right, top], [right, bottom], [left, bottom]]
  return points.map(([x, y]) => x + ',' + y).join(' ')
}

export type PlacedSpine = { source: SpineRegion; bbox: SpineRegion['bbox'] }

type ExpectedSpine = { candidateId: number; bbox: SpineRegion['bbox'] }

/** 2D·3D의 예상 위치에 공간을 만든다. 잘라낼 원본 좌표는 그대로 두고 표시 좌표만 바꾼다. */
export function placeExpectedSpines(
  pieces: readonly PlacedSpine[],
  order: readonly BrowseTarget[],
  frame: ReturnType<typeof captureFrame>,
  unitsPerPixel = 0,
) {
  const expected: ExpectedSpine[] = []
  if (!pieces.length || !order.some(item => item.kind === 'expected')) return { pieces, expected }

  const center = (box: SpineRegion['bbox']) => (box.left + box.right) / 2
  const physical = [...pieces].sort((a, b) => center(a.bbox) - center(b.bbox))
  const index = new Map(physical.map(({ source }, i) => [source.observationId, i]))
  const groups = new Map<number, { ids: number[]; width: number; top: number; bottom: number }>()
  for (let i = 0; i < order.length;) {
    if (order[i].kind === 'book') {
      i++
      continue
    }
    const start = i
    while (order[i]?.kind === 'expected') i++
    const before = start === 0 ? -1 : index.get(order[start - 1].id)
    const after = i === order.length ? physical.length : index.get(order[i].id)
    // 촬영 원본에서 이웃이 멀리 떨어졌거나 인식 영역이 빠졌으면 엉뚱한 책에 표시하지 않는다.
    if (before === undefined || after === undefined || after !== before + 1) continue
    const prev = physical[before]?.bbox
    const next = physical[after]?.bbox
    const anchor = prev ?? next
    if (!anchor) continue
    const top = Math.max(prev?.top ?? 0, next?.top ?? 0)
    const bottom = Math.min(prev?.bottom ?? Infinity, next?.bottom ?? Infinity)
    const thickness = Math.min(anchor.right - anchor.left, next ? next.right - next.left : Infinity)
    if (bottom <= top || thickness <= 0) continue
    const width = Math.max(thickness * .54, 24 * unitsPerPixel)
    groups.set(after, { ids: order.slice(start, i).map(item => item.id), width, top, bottom })
  }
  if (!groups.size) return { pieces, expected }

  // 기울어진 책의 경계가 이웃 너머로 튀어나와도 점선과 겹치지 않도록 양쪽 묶음 전체를 본다.
  const leftEdges: number[] = []
  for (let i = physical.length - 1; i >= 0; i--) {
    leftEdges[i] = Math.min(physical[i].bbox.left, leftEdges[i + 1] ?? Infinity)
  }
  const gap = Math.max(frame.width * .014, 9 * unitsPerPixel)
  const shifted: PlacedSpine[] = []
  let offset = 0
  let right = -Infinity
  for (let i = 0; i <= physical.length; i++) {
    const group = groups.get(i)
    if (group) {
      const { ids, width, top, bottom } = group
      const span = ids.length * (width + gap) - gap
      const next = (leftEdges[i] ?? Infinity) + offset
      let left = right + gap
      if (i === 0) left = next - gap - span
      else if (i < physical.length) left = Math.max(left, (right + next - span) / 2)
      for (const candidateId of ids) {
        expected.push({ candidateId, bbox: { left, right: left + width, top, bottom } })
        left += width + gap
      }
      if (left - next > 1e-6) offset += left - next
    }
    if (i === physical.length) break
    const { source, bbox } = physical[i]
    right = Math.max(right, bbox.right + offset)
    shifted.push({ source, bbox: { ...bbox, left: bbox.left + offset, right: bbox.right + offset } })
  }

  // 양옆 여백을 먼저 쓰고, 그래도 넘치면 전체 폭을 같은 비율로 줄인다.
  const start = Math.min(leftEdges[0], expected[0].bbox.left)
  const end = Math.max(right, expected.at(-1)!.bbox.right)
  const limit = frame.x + frame.width
  if (offset === 0 && start >= frame.x && end <= limit) return { pieces, expected }
  const margin = frame.width * .01
  const scale = Math.min(1, (frame.width - 2 * margin) / (end - start))
  const origin = Math.max(frame.x + margin, Math.min(start - offset / 2, limit - margin - (end - start) * scale))
  const fit = (box: SpineRegion['bbox']) => {
    box.left = origin + (box.left - start) * scale
    box.right = origin + (box.right - start) * scale
  }
  for (const piece of shifted) fit(piece.bbox)
  for (const slot of expected) fit(slot.bbox)
  return { pieces: shifted, expected }
}

/** 원본 좌표는 사진을 자르는 데 쓰고, 실제로 순서가 바뀐 구간에만 새 표시 좌표를 부여한다. */
export function arrangeSpines(spines: readonly SpineRegion[], order: readonly number[]): PlacedSpine[] | null {
  const byId = new Map(spines.map(s => [s.observationId, s]))
  const visible = order.flatMap(id => byId.get(id) ?? [])
  const ids = new Set(visible.map(s => s.observationId))
  if (ids.size < 2 || ids.size !== visible.length || byId.size !== spines.length) return null

  const center = (s: SpineRegion) => (s.bbox.left + s.bbox.right) / 2
  const original = [...spines].sort((a, b) => center(a) - center(b))
  // 검토 제외 등 목록에 없는 책등은 사진에 남기되 다른 도서의 정보를 연결하지 않는다.
  let index = 0
  const placed = original.map(s => ids.has(s.observationId) ? visible[index++] : s)
  const first = placed.findIndex((s, i) => s !== original[i])
  if (first === -1) return null
  const last = placed.findLastIndex((s, i) => s !== original[i])
  const affected = placed.slice(first, last + 1)
  let left = Math.min(...affected.map(s => s.bbox.left))
  const end = Math.max(...affected.map(s => s.bbox.right))
  const width = (s: SpineRegion) => s.bbox.right - s.bbox.left
  if (affected.some(s => !(width(s) > 0))) return null
  // 기울어진 책등의 경계 상자는 서로 겹칠 수 있다. 책마다 두께 비율을 유지하며 구간 폭에 맞춘다.
  const totalWidth = affected.reduce((sum, s) => sum + width(s), 0)
  const scale = Math.min(1, (end - left) / totalWidth)
  const gap = Math.max(0, end - left - totalWidth) / (last - first)
  return placed.map((source, i) => {
    if (i < first || i > last) return { source, bbox: source.bbox }
    const right = left + width(source) * scale
    const bbox = { ...source.bbox, left, right }
    left = right + gap
    return { source, bbox }
  })
}

type Label = { left: number; top: number; width: number; height: number }

/** 폭이 좁은 책이 연속되어도 상태 표지가 겹치지 않도록 같은 책등 안에서 아래로 내린다. */
export function placeLabels(
  spines: { region: SpineRegion; label: string }[],
  frame: ReturnType<typeof captureFrame>,
  width: number,
  expected: readonly ExpectedSpine[] = [],
) {
  const scale = width / frame.width
  const placed: Label[] = []
  const labels = new Map<number, Label>()
  // 작은 화면에서 공간이 부족하면 이상 도서 안내가 정상 체크보다 우선한다.
  const byPriority = [...spines].sort((a, b) => Number(a.label === '정상') - Number(b.label === '정상'))
  for (const { region: { bbox, observationId }, label } of byPriority) {
    const lines = label.split(' · ')
    const w = label === '정상' ? 21 : 14 + 12 * Math.max(...lines.map(line => line.length))
    const height = label === '정상' ? 21 : 8 + 16 * lines.length
    const center = ((bbox.left + bbox.right) / 2 - frame.x) * scale
    // 상태 표지의 너비가 책등보다 클 때도 점선의 클릭 영역을 가리지 않는다.
    let min = 0
    let max = width
    for (const slot of expected) {
      const box = slot.bbox
      if (box.right <= bbox.left) min = Math.max(min, (box.right - frame.x) * scale + 5)
      if (box.left >= bbox.right) max = Math.min(max, (box.left - frame.x) * scale - 5)
    }
    if (expected.length && max - min < w) continue
    const left = Math.max(min, Math.min(max - w, center - w / 2))
    let top = (bbox.top - frame.y) * scale + 5
    for (const other of placed) {
      if (other.left + other.width + 3 > left && left + w + 3 > other.left &&
          other.top + other.height + 3 > top && top + height + 3 > other.top) {
        top = other.top + other.height + 3
      }
    }
    if (top + height > (bbox.bottom - frame.y) * scale) continue
    const tag = { left, top, width: w, height }
    placed.push(tag)
    placed.sort((a, b) => a.top - b.top)
    labels.set(observationId, tag)
  }
  return labels
}
