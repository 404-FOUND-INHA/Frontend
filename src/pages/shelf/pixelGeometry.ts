import type { Layout } from '@/pages/scan/roomPixels'
import type { PlacedShelf } from './ShelfMapCanvas'
import type { ShelfShape, Size, View } from './mapGeometry'

type PixelShelf = Layout['shelves'][number]
type PixelLabel = Pick<PlacedShelf, 'entry' | 'label'> & {
  x: number
  y: number
  width: number
  shift: number
  compact: boolean
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** 선택 시 화면에 들어와야 하는 범위에는 서가 앞면과 윗면이 모두 포함된다. */
export function pixelShape({ center, corners }: PixelShelf, height: number): ShelfShape {
  return {
    cx: center.x,
    cy: center.y - height / 2,
    width: 2 * Math.max(...corners.map((p) => Math.abs(p.x - center.x))),
    depth: 2 * Math.max(...corners.map((p) => Math.abs(p.y - center.y))) + height,
    rotation: 0,
    sizeUnknown: false,
  }
}

/** 윗면의 뒷변과 바닥의 앞변을 연결한다. 앞쪽 서가를 마지막에 그려 클릭 영역도 그림과 일치시킨다. */
export function shelfOutline({ corners }: PixelShelf, height: number) {
  return corners.flatMap((a, i) => {
    const b = corners[(i + 1) % corners.length]
    const lift = b.x >= a.x ? height : 0
    return [`${a.x},${a.y - lift}`, `${b.x},${b.y - lift}`]
  }).join(' ')
}

/** 선택, 이상 알림, 나머지 이름 순으로 공간을 배정한다. 확대하면 가려진 이름을 다시 표시한다. */
export function pixelLabels(
  shelves: readonly PlacedShelf[], view: View, size: Size, selectedId: number | null, small: boolean,
) {
  const priority = ({ entry }: PlacedShelf) =>
    entry.shelfId === selectedId ? 2 : entry.markers.some((m) => m !== 'normal') ? 1 : 0
  const labels: PixelLabel[] = []
  for (const item of [...shelves].sort((a, b) => priority(b) - priority(a))) {
    const { entry, label, shape } = item
    const x = view.x + shape.cx * view.scale
    const y = view.y + (shape.cy - shape.depth / 2) * view.scale
    const marks = entry.markers.length * (small ? 13 : 17)
    const chars = [...entry.shelfCode].reduce((n, c) => n + (c.charCodeAt(0) > 127 ? 1.8 : 1), 0)
    const full = (small ? 11 : 16) + Math.min(small ? 65 : 104, chars * (small ? 8 : 9)) + marks
    const overlaps = (width: number, shift: number) => labels.some((l) =>
      Math.abs(l.x - x - shift) < (width + l.width) / 2 + 3 && Math.abs(l.y - y) < (small ? 28 : 34))
    // 이름만 살짝 옮겨도 겹침이 해소되면 꼬리는 그대로 서가 위에 둔다.
    const offset = [0, -6, 6, -12, 12].find((n) =>
      x + n >= full / 2 && x + n <= size.width - full / 2 && !overlaps(full, n))
    const compact = entry.shelfId !== selectedId && offset === undefined
    const width = compact ? marks + 8 : full
    if (compact && (!marks || overlaps(width, 0))) continue
    const inside = clamp(x, width / 2, size.width - width / 2)
    const shift = offset ?? (compact ? 0 : clamp(inside - x, 10 - width / 2, width / 2 - 10))
    labels.push({ entry, label, x: x + shift, y, compact, width, shift })
  }
  return labels
}
