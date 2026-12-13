import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Camera } from 'lucide-react'
import { isRejected } from '@/api/outcome'
import { apiMode } from '@/config/env'
import { homeSessionsQueryOptions, OPEN_SESSION_STATUSES } from '@/hooks/home/homeQueries'
import { SESSION_POLL_INTERVAL } from '@/hooks/scan/useScanSession'
import RoomArtwork from '@/pages/scan/RoomArtwork'
import { projectRoom, ROOM_WIDTH, ROOM_HEIGHT } from '@/pages/scan/roomPixels'
import type { ScanSessionResponse } from '@/types/scan/api'
import { MapViewport, type ShelfMapCanvasProps } from './ShelfMapCanvas'
import { pixelLabels, pixelShape, shelfOutline } from './pixelGeometry'
import './shelfPixel.css'

export interface PixelRoom {
  zone: string
  floorNo?: number | null
  session: ScanSessionResponse | null
}

type Props = ShelfMapCanvasProps & PixelRoom

export default function ShelfPixelCanvas(props: Props) {
  const units = props.shelves.map(({ entry, shape }) => ({ ...shape, id: entry.shelfId, code: entry.shelfCode }))
  // 선택·재조회로 서가 객체가 바뀌어도 배치가 같으면 카메라와 사서의 동선을 유지한다.
  return <PixelFloor key={JSON.stringify(units)} {...props} units={units} />
}

function PixelFloor({ shelves, zone, floorNo, session, units, ...props }: Props & {
  units: Parameters<typeof projectRoom>[0]
}) {
  const [layout] = useState(() => projectRoom(units))
  // 배치도의 기준 회차는 결과를 받은 회차다. 첫 촬영을 기다리는 동안에는 카메라만 별도로 표시한다.
  const pending = useQuery({
    ...homeSessionsQueryOptions(OPEN_SESSION_STATUSES),
    select: (sessions) => sessions.find((s) => s.zone === zone && s.floorNo === floorNo && s.status === 'IN_PROGRESS'),
    refetchInterval: (query) => apiMode() === 'http' && !isRejected(query.state.error) ? SESSION_POLL_INTERVAL : false,
  })
  const waiting = session?.status === 'IN_PROGRESS' ||
    (!pending.isError && pending.data !== undefined && pending.data.id !== session?.id)
  const byId = new Map(shelves.map((s) => [s.entry.shelfId, s]))
  const projected = layout.shelves.map((s) => ({
    ...byId.get(s.id)!,
    shape: pixelShape(s, layout.h),
  }))
  const alerts = session?.status === 'REVIEW'
    ? shelves.filter(({ entry }) => entry.markers.some((m) => m !== 'normal')).map(({ entry }) => ({ id: entry.shelfId }))
    : []
  return (
    <MapViewport {...props} shelves={projected}
      bounds={{ minX: 12, maxX: ROOM_WIDTH - 12, minY: 0, maxY: ROOM_HEIGHT }}
      render={({ size, view }) => {
        const small = size.width <= 580 || projected.length > 5
        const labels = pixelLabels(projected, view, size, props.selectedId, small)
        return (
          <div className="shelf-pixel" data-actor={waiting ? 'camera' : 'librarian'} data-small={small}>
            <div className="shelf-pixel-art" style={{
              left: view.x, top: view.y, width: ROOM_WIDTH * view.scale, height: ROOM_HEIGHT * view.scale,
            }}>
              <RoomArtwork layout={layout} actor={waiting ? 'camera' : 'librarian'} alerts={alerts} />
            </div>
            <svg className="shelf-map-svg" width={size.width} height={size.height}
              role="group" aria-label="서가 픽셀 뷰" data-scale={view.scale.toFixed(4)}>
              {layout.shelves.map((s) => {
                const { entry, label } = byId.get(s.id)!
                const selected = props.selectedId === s.id
                return (
                  <g key={s.id} className="pixel-shelf" data-shelf-id={s.id} data-markers={entry.markers.join(' ')}
                    role="button" tabIndex={0} aria-pressed={selected} aria-label={label}>
                    <title>{label}</title>
                    <polygon points={shelfOutline(s, layout.h)} transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}
                      vectorEffect="non-scaling-stroke" />
                  </g>
                )
              })}
            </svg>
            {labels.map(({ entry, label, x, y, compact, shift }) => (
              <div key={entry.shelfId} data-shelf-id={entry.shelfId} className="pixel-label"
                data-selected={props.selectedId === entry.shelfId} data-compact={compact}
                style={{ left: x, top: y }} title={label} aria-hidden="true">
                <span style={{ marginLeft: -shift }} />
                {!compact && <strong>{entry.shelfCode}</strong>}
                {entry.markers.map((marker) => (
                  <i key={marker} className={`shelf-swatch shelf-swatch--${marker}`}>{marker !== 'normal' && '!'}</i>
                ))}
              </div>
            ))}
            {waiting && session?.status !== 'IN_PROGRESS' &&
              <span className="pixel-waiting" role="status"><Camera size={16} aria-hidden />
                {session ? '점검 진행 중 · 이전 결과 표시' : '점검 진행 중'}
              </span>}
          </div>
        )
      }}
    />
  )
}
