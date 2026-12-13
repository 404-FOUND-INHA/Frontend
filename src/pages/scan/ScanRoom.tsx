import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { ScanSessionResponse } from '@/types/scan/api'
import { buildShelfMapModel, type ShelfMapEntry } from '@/pages/shelf/shelfMapModel'
import { MARKER_LABEL } from '@/pages/shelf/shelfMapText'
import { useShelfRoundData } from '@/pages/shelf/useShelfRoundData'
import { FROM_MAP_STATE, shelfPaths } from '@/pages/shelf/shelfPaths'
import ReviewLibrarian from './ReviewLibrarian'
import { renderRoom, layoutRoom, ROOM_HEIGHT, ROOM_WIDTH, type Layout } from './roomPixels'
import './scanRoom.css'

// Reuse the shelf tab's unresolved counts, including changes made since the scan.
// Normal totals would need per-book observations. These pins only use issues.
function issuesOf(entry: ShelfMapEntry) {
  const counts = {
    misplaced: entry.counts?.misplaced,
    reviewRequired: entry.counts?.reviewRequired,
    missing: entry.missing?.total,
    disposal: entry.disposal,
  }
  const issues = entry.markers.flatMap((kind) => {
    if (kind === 'normal' || !counts[kind]) return []
    return [{ kind, text: MARKER_LABEL[kind] + ' ' + counts[kind] + '권' }]
  })
  return issues.length ? [{ id: entry.shelfId, code: entry.shelfCode, issues }] : []
}
type Alert = ReturnType<typeof issuesOf>[number]
type Pin = Alert & { x: number; y: number }
const describe = (alert: Alert) => alert.code + ' ' + alert.issues.map((i) => i.text).join(' · ')

interface ScanRoomProps {
  session: ScanSessionResponse
  zone: string
  statusTitle: string
  fallback: ReactNode
}

export default function ScanRoom({ session, zone, statusTitle, fallback }: ScanRoomProps) {
  const waiting = session.status === 'IN_PROGRESS'
  const round = useShelfRoundData(zone, waiting ? { status: 'none' } : { status: 'ready', session }, [])
  const shelves = round.shelves.status === 'ready' ? round.shelves.data : undefined
  const layout = useMemo(() => layoutRoom(shelves ?? [], zone, session.floorNo), [shelves, zone, session.floorNo])

  const model =
    !waiting && round.shelves.status === 'ready'
      ? buildShelfMapModel({ ...round, shelves: round.shelves, observations: new Map() }, session.floorNo)
      : undefined
  const alerts = model?.kind === 'map' ? model.entries.flatMap(issuesOf) : []
  const placed = new Set(layout?.anchors.map((a) => a.id))
  const outside = alerts.filter((a) => !placed.has(a.id))
  const loading = [
    round.shelves,
    round.analysis,
    round.reviews,
    round.decisions,
    round.missing,
    round.disposal,
    round.evaluation,
    round.disposalDecisions,
  ].some((q) => q.status === 'loading')
  if (!layout && !alerts.length && !loading) return fallback

  let message = statusTitle
  if (!waiting && !loading) {
    if (round.failures.length || model?.kind !== 'map' || model.entries.some((e) => e.counts?.unconfirmed)) {
      message = '일부 점검 결과를 확인할 수 없어요'
    } else if (alerts.length) {
      message = '확인이 필요한 서가 ' + alerts.length + '곳'
    } else if (!model.entries.some((e) => e.inspection === 'observed')) {
      message = '관측된 도서가 없어요'
    }
  }

  return (
    <div className="room-wait" data-waiting={waiting} aria-busy={loading}>
      {layout ? (
        <RoomScene
          layout={layout}
          alerts={alerts}
          sessionId={session.id}
          actor={waiting ? 'camera' : session.status === 'REVIEW' && !loading ? 'librarian' : null}
        />
      ) : (
        loading && <div className="room-scene" aria-hidden="true" />
      )}
      <p role="status">{message}</p>
      {outside.length > 0 && (
        <div className="room-unplaced">
          {outside.map((a) => (
            <Link key={a.id} to={shelfPaths.detail(a.id, session.id)} state={FROM_MAP_STATE}>
              {describe(a)} <small>배치도 외</small> <Arrow />
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

function Arrow() {
  return (
    <svg viewBox="0 0 10 14" width="9" height="13" fill="currentColor" aria-hidden="true" shapeRendering="crispEdges">
      <path d="M0 0h4v2h2v2h2v2h2v2H8v2H6v2H4v2H0v-2h2v-2h2V8h2V6H4V4H2V2H0z" />
    </svg>
  )
}

// Place each bubble over its shelf. Shift the box without shifting its pointer.
// When there is no room for the text, keep one active bubble and a pin at every issue.
function positions(pins: Pin[], width: number, size: number) {
  const gap = size + 7
  const latest: number[] = []
  for (let i = pins.length - 1; i >= 0; i--) {
    latest[i] = Math.min((latest[i + 1] ?? width + 7) - gap, (pins[i].x * width) / 100 - 14)
  }
  const left: number[] = []
  for (let i = 0; i < pins.length; i++) {
    const x = (width * pins[i].x) / 100
    const start = Math.max((left[i - 1] ?? -gap) + gap, Math.min(x - size / 2, latest[i]))
    if (start > latest[i] || x - start > size - 14) return undefined
    left.push(start)
  }
  return left
}

function RoomScene({
  layout,
  alerts,
  sessionId,
  actor,
}: {
  layout: Layout
  alerts: Alert[]
  sessionId: number
  actor: 'camera' | 'librarian' | null
}) {
  const waiting = actor === 'camera'
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    if (canvas.current) return renderRoom(canvas.current, layout, waiting)
  }, [layout, waiting])

  const container = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [selected, setSelected] = useState<number>()
  const previewTap = useRef<number | null>(null)
  useLayoutEffect(() => {
    const el = container.current
    if (!el) return
    const measure = () => setWidth(el.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const byId = new Map(alerts.map((a) => [a.id, a]))
  const pins = layout.anchors
    .flatMap(({ id, x, y }) => {
      const a = byId.get(id)
      return a ? [{ ...a, x, y }] : []
    })
    .sort((a, b) => a.x - b.x)
  const size = width < 420 ? 150 : width < 540 || pins.length > 2 ? 170 : 180
  const offsets = positions(pins, width, size)
  const active = pins.find((p) => p.id === selected) ?? pins.find((p) => p.issues.length > 1) ?? pins[0]
  const sparse = !!offsets
  const labels = layout.labels.filter(
    (label) =>
      !byId.has(label.id) &&
      !pins.some((p) => (Math.abs(label.x - p.x) * width) / 100 < size * 0.68 && label.y <= p.y + 4),
  )
  // Reserve room for the tallest alert once, even when hovering between shelves.
  const pixelsPerPercent = (width * ROOM_HEIGHT) / ROOM_WIDTH / 100
  const minY = Math.min(100, ...pins.map((p) => p.y)) * pixelsPerPercent
  const rows = Math.max(1, ...pins.map((p) => p.issues.length))
  const needed = (width < 420 ? 40 + 18 * (rows - 1) : 44 + 22 * (rows - 1)) + (sparse ? 9 : 23)
  const extra = width && pins.length ? Math.max(0, Math.ceil(needed - minY - 12)) : 0
  return (
    <div className="room-scene" ref={container} style={{ marginTop: extra }}>
      <canvas ref={canvas} width={ROOM_WIDTH} height={ROOM_HEIGHT} aria-hidden="true" />
      {actor === 'librarian' && <ReviewLibrarian layout={layout} alerts={alerts} />}
      <div className="room-pins">
        {labels.map((l) => (
          <span key={l.id} className="room-label" aria-hidden="true" style={{ left: l.x + '%', top: l.y + '%' }}>
            {l.code}
          </span>
        ))}
        {width > 0 &&
          pins.map((p, i) => {
            const x = (p.x * width) / 100
            const left = offsets?.[i] ?? Math.max(0, Math.min(width - size, x - size / 2))
            const open = sparse || active.id === p.id
            const color = p.issues[0].kind
            // Keep the expanded notification clear of other pins above it.
            const ceiling = sparse
              ? p.y
              : Math.min(
                  ...pins
                    .filter((q) => Math.abs((q.x * width) / 100 - left - size / 2) < size / 2 + 16)
                    .map((q) => q.y),
                )
            const stem = (p.y - ceiling) * pixelsPerPercent + (sparse ? 0 : 14)
            const style = {
              left: p.x + '%',
              top: p.y + '%',
              '--width': size + 'px',
              '--tail': x - left + 'px',
              '--stem': stem + 'px',
            } as CSSProperties
            return (
              <Link
                key={p.id}
                className="room-pin"
                style={style}
                data-tone={color}
                data-open={open}
                data-dense={!sparse}
                aria-label={describe(p) + ' · 서가에서 확인'}
                to={shelfPaths.detail(p.id, sessionId)}
                state={FROM_MAP_STATE}
                onPointerEnter={(e) => {
                  if (e.pointerType === 'mouse') setSelected(p.id)
                }}
                onPointerDown={(e) => {
                  previewTap.current = !open && e.pointerType !== 'mouse' ? p.id : null
                  setSelected(p.id)
                }}
                onClick={(e) => {
                  if (e.detail && previewTap.current === p.id) e.preventDefault()
                  previewTap.current = null
                }}
                onFocus={() => setSelected(p.id)}
              >
                {!sparse && <span className="room-dot" aria-hidden="true" />}
                {open && <span className="room-stem" aria-hidden="true" />}
                {open && (
                  <span className="room-bubble" aria-hidden="true">
                    <span className="room-bubble-code">{p.code}</span>
                    <span className="room-bubble-counts">
                      {p.issues.map((issue) => (
                        <span key={issue.kind} data-tone={issue.kind}>
                          {issue.text}
                        </span>
                      ))}
                    </span>
                    <Arrow />
                  </span>
                )}
              </Link>
            )
          })}
      </div>
    </div>
  )
}
