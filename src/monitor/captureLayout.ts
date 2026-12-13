import type { ShelfCapture, SpineRegion } from '@/api/shelfCapture'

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

type Label = { left: number; top: number; width: number; height: number }

/** 폭이 좁은 책이 연속되어도 상태 표지가 겹치지 않도록 같은 책등 안에서 아래로 내린다. */
export function placeLabels(spines: { region: SpineRegion; label: string }[], frame: ReturnType<typeof captureFrame>, width: number) {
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
    const left = Math.max(0, Math.min(width - w, center - w / 2))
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
