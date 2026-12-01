import { useId, useRef, useState, type PointerEvent } from 'react'
import { boundsOf, type Bounds, type ShelfShape } from './mapGeometry'

export interface CanvasShelf {
  key: string
  code: string
  shape: ShelfShape
}

interface Props {
  items: CanvasShelf[]
  selected: string | null
  onSelect: (key: string) => void
  onMove: (key: string, x: number, y: number) => void
}

export default function ShelfPlacementCanvas({ items, selected, onSelect, onMove }: Props) {
  const grid = useId()
  const drag = useRef<{ key: string; dx: number; dy: number } | null>(null)
  const [lockedBounds, lockBounds] = useState<Bounds | null>(null)
  const bounds = lockedBounds ?? boundsOf(items.map((s) => s.shape))
  const margin = 75
  const left = bounds.minX - margin, top = bounds.minY - margin
  const width = bounds.maxX - left + margin, height = bounds.maxY - top + margin

  function point(event: PointerEvent<SVGSVGElement>) {
    const matrix = event.currentTarget.getScreenCTM()
    return matrix && new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  }
  function move(event: PointerEvent<SVGSVGElement>) {
    const p = point(event)
    if (!drag.current || !p) return
    const { key, dx, dy } = drag.current
    onMove(key, Math.round(Math.max(left, Math.min(left + width, p.x - dx))),
      Math.round(Math.max(top, Math.min(top + height, p.y - dy))))
  }
  function end() {
    drag.current = null
    lockBounds(null)
  }
  return (
    <svg className="placement-canvas" viewBox={`${left} ${top} ${width} ${height}`} role="group" aria-label="자료실 서가 배치도"
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return
        const p = point(event)
        const hit = (event.target as Element).closest('[data-key]')?.getAttribute('data-key')
        const item = items.find((s) => s.key === (hit ?? selected))
        if (!p || !item) return
        onSelect(item.key)
        lockBounds(bounds)
        drag.current = { key: item.key, dx: hit ? p.x - item.shape.cx : 0, dy: hit ? p.y - item.shape.cy : 0 }
        event.currentTarget.setPointerCapture(event.pointerId)
        if (!hit) move(event)
      }}
      onPointerMove={(e) => { if (e.isPrimary && drag.current) move(e) }}
      onLostPointerCapture={end}>
      <defs><pattern id={grid} width="20" height="20" patternUnits="userSpaceOnUse">
        <path d="M20 0H0V20" fill="none" stroke="#e2e8f0" strokeWidth="0.7" />
      </pattern></defs>
      <rect x={left} y={top} width={width} height={height} fill={`url(#${grid})`} />
      {items.map(({ key, code, shape }) => (
        <g key={key} data-key={key} transform={`translate(${shape.cx} ${shape.cy})`}
          className={key === selected ? 'placement-draft' : ''}>
          <rect x={-shape.width / 2} y={-shape.depth / 2} width={shape.width} height={shape.depth}
            rx={3} transform={`rotate(${shape.rotation})`} vectorEffect="non-scaling-stroke" />
          <text textAnchor="middle" dominantBaseline="central" fontSize={Math.min(12, shape.width / Math.max(code.length, 1) * 1.5)}>{code || '새 서가'}</text>
        </g>
      ))}
    </svg>
  )
}
