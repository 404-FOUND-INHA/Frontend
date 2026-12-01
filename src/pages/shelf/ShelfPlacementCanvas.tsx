import { useId, type PointerEvent } from 'react'
import type { ShelfResponse } from '@/types/scan/shelf'
import { boundsOf, extentOf, shelfShape, type ShelfShape } from './mapGeometry'

interface Props {
  shelves: ShelfResponse[]
  code: string
  draft: ShelfShape
  onMove: (x: number, y: number) => void
}

export default function ShelfPlacementCanvas({ shelves, code, draft, onMove }: Props) {
  const grid = useId()
  const items = shelves.flatMap((shelf) => {
    const shape = shelfShape(shelf)
    return shape ? [{ code: shelf.shelfCode, shape }] : []
  })
  const bounds = boundsOf(items.map((s) => s.shape))
  const margin = 100
  const extent = extentOf(draft)
  const left = Math.min(bounds.minX - margin, draft.cx - extent.width / 2)
  const top = Math.min(bounds.minY - margin, draft.cy - extent.height / 2)
  const width = Math.max(bounds.maxX + margin, draft.cx + extent.width / 2) - left
  const height = Math.max(bounds.maxY + margin, draft.cy + extent.height / 2) - top

  function move(event: PointerEvent<SVGSVGElement>) {
    const svg = event.currentTarget
    const matrix = svg.getScreenCTM()
    if (!matrix) return
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    // 바깥으로 끌 때 좌표계가 계속 늘어나지 않게 현재 지도 안에서 이동한다.
    const x = Math.max(left + extent.width / 2, Math.min(point.x, left + width - extent.width / 2))
    const y = Math.max(top + extent.height / 2, Math.min(point.y, top + height - extent.height / 2))
    onMove(Math.round(x), Math.round(y))
  }

  function draw(label: string, shape: ShelfShape, selected: boolean) {
    return (
      <g key={selected ? 'draft' : `shelf-${label}`} transform={`translate(${shape.cx} ${shape.cy})`} className={selected ? 'placement-draft' : ''}>
        <rect x={-shape.width / 2} y={-shape.depth / 2} width={shape.width} height={shape.depth}
          rx={3} transform={`rotate(${shape.rotation})`} vectorEffect="non-scaling-stroke" />
        <text textAnchor="middle" dominantBaseline="central" fontSize={Math.min(11, shape.width / Math.max(label.length, 1) * 1.6)}>{label}</text>
      </g>
    )
  }

  return (
    <svg className="placement-canvas" viewBox={`${left} ${top} ${width} ${height}`}
      role="img" aria-label="서가 배치 미리보기"
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        move(event)
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) move(event)
      }}>
      <defs><pattern id={grid} width="20" height="20" patternUnits="userSpaceOnUse">
        <path d="M20 0H0V20" fill="none" stroke="#e2e8f0" strokeWidth="0.7" />
      </pattern></defs>
      <rect x={left} y={top} width={width} height={height} fill={`url(#${grid})`} />
      {items.map((s) => draw(s.code, s.shape, false))}
      {draw(code || '새 서가', draft, true)}
    </svg>
  )
}
