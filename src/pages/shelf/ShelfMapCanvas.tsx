import { Maximize, Minus, Plus } from 'lucide-react'
import ToolButton from '@/components/common/ToolButton'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  MAX_ZOOM,
  areaCenter,
  boundsOf,
  clampView,
  extentOf,
  fitView,
  panBy,
  revealView,
  zoomAt,
  type Bounds,
  type Covers,
  type ShelfShape,
  type Size,
  type View,
} from './mapGeometry'
import type { ShelfInspection, ShelfMapEntry, ShelfMarker } from './shelfMapModel'
import { shelfLabelLayout } from './shelfLabelLayout'
import { useMapGestures } from './useMapGestures'

export interface PlacedShelf {
  entry: ShelfMapEntry
  shape: ShelfShape
  /** 읽어 주는 이름 */
  label: string
}

/** 화면 크기를 재기 전에 쓰는 값 (390px 폭 기준) */
const INITIAL_SIZE: Size = { width: 358, height: 520 }
const ZOOM_STEP = 1.4

const STATE_LABEL: Partial<Record<ShelfInspection, string>> = {
  waiting: '수신 대기',
  noObservation: '관측 0권',
}

export interface ShelfMapCanvasProps {
  shelves: readonly PlacedShelf[]
  selectedId: number | null
  onSelect: (shelfId: number | null) => void
  /** 지도 아래에 겹치는 내용(선택한 서가의 요약). 확대 버튼은 그 위에 놓인다. */
  children?: ReactNode
}

interface LayerProps {
  view: View
  size: Size
  fit: View
  ratio: number
}

function targetShelfId(target: EventTarget) {
  const id = (target as Element).closest('[data-shelf-id]')?.getAttribute('data-shelf-id')
  return id ? Number(id) : null
}

/** 두 보기의 선택·확대·이동·요약 카드 처리는 같고, 좌표계와 그리는 방식만 다르다. */
export function MapViewport({ shelves, bounds, selectedId, onSelect, children, render }: ShelfMapCanvasProps & {
  bounds: Bounds
  render: (props: LayerProps) => ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const zoomRef = useRef<HTMLDivElement>(null)
  const summaryRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState(INITIAL_SIZE)
  // null이면 맞춤 상태다. 화면 크기가 바뀌면 다시 맞춘다.
  const [userView, setUserView] = useState<View | null>(null)

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    let lastWidth = 0
    let lastHeight = 0
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element
      if (width > 0 && height > 0 && (width !== lastWidth || height !== lastHeight)) {
        lastWidth = width
        lastHeight = height
        setSize({ width, height })
        setUserView(null)
      }
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const fit = fitView(bounds, size)
  const view = userView ? clampView(userView, bounds, size) : fit
  const ratio = view.scale / fit.scale

  const update = (change: (current: View) => View) =>
    setUserView((old) => {
      const current = old ? clampView(old, bounds, size) : fit
      const next = change(current)
      return next === current ? old : next
    })

  const gestures = useMapGestures(ref, {
    onPan: (dx, dy) => update((v) => panBy(v, dx, dy, bounds, size)),
    onZoom: (point, factor, dx = 0, dy = 0) =>
      update((v) => panBy(zoomAt(v, point, factor, bounds, size), dx, dy, bounds, size)),
  })

  /** 지금 지도를 가리는 요약 카드와 확대 버튼의 위치 */
  const measureCovers = (): Covers => {
    const surface = ref.current?.getBoundingClientRect()
    const buttons = zoomRef.current?.getBoundingClientRect()
    const card = summaryRef.current?.getBoundingClientRect()
    if (!surface || !buttons) return {}
    return {
      bottom: card && card.height > 0 ? surface.bottom - card.top : undefined,
      buttons: { x: buttons.left - surface.left, y: buttons.top - surface.top },
    }
  }
  const reveal = (shelfId: number) => {
    const target = shelves.find((s) => s.entry.shelfId === shelfId)
    if (!target) return
    const covers = measureCovers()
    update((v) => revealView(v, target.shape, bounds, size, covers))
  }
  const revealRef = useRef(reveal)
  useLayoutEffect(() => {
    revealRef.current = reveal
  })

  // 요약 카드는 선택한 뒤에 그려지고 내용에 따라 높이가 달라진다. 선택, 카드 높이, 지도 크기가 바뀔 때마다
  // 선택한 서가가 가리지 않게 옮긴다. 사용자가 지도를 옮기거나 확대한 것만으로는 되돌리지 않는다.
  useEffect(() => {
    const summary = summaryRef.current
    if (selectedId === null || !summary) return
    // 관찰을 시작할 때도 한 번 불린다.
    const observer = new ResizeObserver(() => revealRef.current(selectedId))
    observer.observe(summary)
    return () => observer.disconnect()
  }, [selectedId, size])

  const select = (shelfId: number | null) => {
    onSelect(shelfId)
    // 새로 고른 서가는 카드가 그려진 뒤에 옮긴다. 이미 고른 서가를 다시 누르면 바로 옮긴다.
    if (shelfId !== null && shelfId === selectedId) reveal(shelfId)
  }
  const zoomBy = (factor: number) => update((v) => zoomAt(v, areaCenter(size), factor, bounds, size))

  return (
    <>
      <div
        ref={ref}
        className="shelf-map-surface"
        {...gestures.handlers}
        onClick={(event) => {
          if (gestures.consumeDrag()) return
          select(targetShelfId(event.target))
        }}
        onKeyDown={(event) => {
          const id = targetShelfId(event.target)
          if (id === null) return
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            select(id)
          } else if (event.key === 'Escape') onSelect(null)
        }}
        onFocus={(event) => {
          // 눌러서 생긴 포커스에는 지도를 옮기지 않는다.
          const id = targetShelfId(event.target)
          if (id !== null && event.target.matches(':focus-visible')) reveal(id)
        }}
      >
        {render({ view, size, fit, ratio })}
      </div>

      <div className="shelf-map-overlay">
        <div ref={zoomRef} className="shelf-map-zoom" role="group" aria-label="지도 확대·축소">
          <ToolButton label="확대" icon={Plus} disabled={view.scale >= fit.scale * MAX_ZOOM - 1e-6}
            onClick={() => zoomBy(ZOOM_STEP)} />
          <ToolButton label="축소" icon={Minus} disabled={view.scale <= fit.scale + 1e-6}
            onClick={() => zoomBy(1 / ZOOM_STEP)} />
          <ToolButton label="전체 보기" icon={Maximize} onClick={() => {
            setUserView(null)
            if (selectedId !== null) reveal(selectedId)
          }} />
        </div>
        <div ref={summaryRef} className="shelf-map-summary">
          {children}
        </div>
      </div>
    </>
  )
}

/** 확대해도 서가 코드와 표시의 크기가 같도록 지도 좌표를 화면 좌표로 바꿔 그린다. */
export default function ShelfMapCanvas(props: ShelfMapCanvasProps) {
  const { shelves, selectedId } = props
  return (
    <MapViewport {...props} bounds={boundsOf(shelves.map((s) => s.shape))}
      render={({ view, size, fit, ratio }) => (
        <svg
          className="shelf-map-svg"
          width={size.width}
          height={size.height}
          role="group"
          aria-label="서가 배치도"
          data-scale={view.scale.toFixed(4)}
        >
          {/* 맞춤 화면의 테두리도 서가와 같은 비율로 확대·이동한다. */}
          <g
            pointerEvents="none"
            aria-hidden="true"
            transform={`translate(${view.x - fit.x * ratio} ${view.y - fit.y * ratio}) scale(${ratio})`}
          >
            <rect className="floor-outline" x="4" y="4" width={size.width - 8} height={size.height - 8} />
            <path
              className="floor-trim"
              d={`M16 4H${size.width - 16} M30 ${size.height - 4}H${size.width - 30}`}
            />
          </g>
          {shelves.map(({ entry, shape, label }) => {
            const selected = entry.shelfId === selectedId
            const inactive = entry.inspection === 'notTargeted'
            const extent = extentOf(shape)
            const width = shape.width * view.scale
            const depth = shape.depth * view.scale
            const classes = [
              'shelf-node',
              selected && 'shelf-node--selected',
              inactive && 'shelf-node--inactive',
              shape.sizeUnknown && 'shelf-node--unsized',
            ]
            return (
              <g
                key={entry.shelfId}
                className={classes.filter(Boolean).join(' ')}
                data-shelf-id={entry.shelfId}
                data-markers={entry.markers.join(' ')}
                transform={`translate(${shape.cx * view.scale + view.x} ${shape.cy * view.scale + view.y})`}
                role="button"
                tabIndex={0}
                aria-pressed={selected}
                aria-label={label}
              >
                <g transform={`rotate(${shape.rotation})`}>
                  {selected && (
                    <rect className="shelf-ring" x={-width / 2 - 4} y={-depth / 2 - 4} width={width + 8} height={depth + 8} rx={1} />
                  )}
                  <rect className="shelf-box" x={-width / 2} y={-depth / 2} width={width} height={depth} />
                  {Math.min(width, depth) > 12 && (
                    <rect className="shelf-face" x={4 - width / 2} y={4 - depth / 2} width={width - 8} height={depth - 8} />
                  )}
                </g>
                <ShelfLabel
                  code={entry.shelfCode}
                  state={STATE_LABEL[entry.inspection]}
                  markers={entry.markers}
                  width={extent.width * view.scale}
                  height={extent.height * view.scale}
                />
              </g>
            )
          })}
        </svg>
      )}
    />
  )
}

/** 서가 코드, 상태 글, 색 표시. 좁은 세로형에서는 이름만 서가의 긴 방향으로 돌린다. */
function ShelfLabel({
  code,
  state,
  markers,
  width,
  height,
}: {
  code: string
  state: string | undefined
  markers: readonly ShelfMarker[]
  width: number
  height: number
}) {
  const { text, textLength, fontSize, rotate, wide, left, top, columns, mark, gap, pad } =
    shelfLabelLayout(code, width, height, markers.length)
  const sideSpace = (width - textLength) / 2 - pad - 3

  return (
    <g className="shelf-label" pointerEvents="none">
      <text
        className="shelf-code"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={fontSize}
        textLength={textLength}
        lengthAdjust="spacingAndGlyphs"
        transform={rotate ? 'rotate(-90)' : undefined}
      >
        {text}
      </text>
      {state && !rotate && (
        wide ? (
          markers.length === 0 && sideSpace >= 44 && (
            <text className="shelf-state" x={width / 2 - pad} textAnchor="end" dy="0.35em">
              {state}
            </text>
          )
        ) : (
          width >= 54 && height >= 2 * (fontSize + 14) && (
            <text className="shelf-state" y={fontSize + 3} textAnchor="middle" dy="0.35em">
              {state}
            </text>
          )
        )
      )}
      {markers.map((marker, index) => (
        <rect
          key={marker}
          className={`shelf-mark shelf-mark--${marker}`}
          x={left + (index % columns) * (mark + gap)}
          y={top + Math.floor(index / columns) * (mark + gap)}
          width={mark}
          height={mark}
          rx={1}
        />
      ))}
    </g>
  )
}
