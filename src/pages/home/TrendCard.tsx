import { lazy, Suspense, useState, type PointerEvent } from 'react'
import SearchSelect from '@/components/common/SearchSelect'
import { formatRoomName } from '@/pages/scan/scanCreateForm'
import type { ShelfMarker } from '@/pages/shelf/shelfMapModel'
import { useSessionStatusQueries } from '@/hooks/home/homeQueries'
import { LEGEND_MARKERS, MARKER_LABEL } from '@/pages/shelf/shelfMapText'
import type { ScanRoomResponse, ScanSessionResponse } from '@/types/scan/api'
import { sessionShortLabel, statusCounts, trendDelta, type StatusCounts } from './homeView'

const books = (value: number | null) => value === null ? '—' : value.toLocaleString('ko-KR') + '권'

const TrendDetail = lazy(() => import('./TrendDetail'))
const INSET = 0.08

// 다섯 행의 작은 그래프는 같은 가로 눈금을 쓴다. 값이 빠진 회차도 자리를 유지한다.
function TrendLine({ values, active, onInspect }: {
  values: (number | null)[]
  active: number
  onInspect: (index: number) => void
}) {
  const max = Math.max(1, ...values.map(v => v ?? 0))
  const last = values.length - 1
  const x = (i: number) => last === 0 ? '50%' : `${(INSET + (1 - 2 * INSET) * i / last) * 100}%`
  const y = (v: number) => 33 - 25 * v / max
  function inspect(event: PointerEvent<SVGSVGElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    const fraction = ((event.clientX - left) / width - INSET) / (1 - 2 * INSET)
    onInspect(Math.round(Math.min(1, Math.max(0, fraction)) * last))
  }

  return (
    <svg className="home-mini-line" aria-hidden="true" width="100%" height="41"
      onPointerMove={inspect} onPointerLeave={() => onInspect(-1)}>
      {active >= 0 && <line className="home-cursor" x1={x(active)} x2={x(active)} y1="0" y2="41" />}
      {values.map((value, i) => {
        const prev = values[i - 1]
        if (value === null || prev == null) return null
        return <line key={i} x1={x(i - 1)} x2={x(i)} y1={y(prev)} y2={y(value)} stroke="currentColor" strokeWidth="2.5" />
      })}
      {values.map((value, i) => value !== null && (
        <circle key={i} cx={x(i)} cy={y(value)} r={i === active ? 5 : i === last ? 3.5 : 2.5}
          fill="currentColor" stroke={i === active ? 'white' : 'none'} strokeWidth="1.5" />
      ))}
    </svg>
  )
}

interface TrendCardProps {
  /** 오래된 순의 확정 회차 전체 */
  sessions: ScanSessionResponse[]
  rooms: ScanRoomResponse[]
  zone: string
  onZoneChange: (zone: string) => void
}

const MAX_TREND_SESSIONS = 10

function showLatest(element: HTMLDivElement | null) {
  if (element) element.scrollLeft = element.scrollWidth
}

export default function TrendCard({ sessions: available, rooms, zone, onZoneChange }: TrendCardProps) {
  const [count, setCount] = useState(3)
  const limit = Math.min(available.length, MAX_TREND_SESSIONS)
  const sessions = available.slice(-Math.min(count, limit))
  const ids = sessions.map((s) => s.id)
  const { analyses, missing, disposal } = useSessionStatusQueries(
    ids,
    sessions.map(() => true),
  )
  const counts: StatusCounts[] = sessions.map((session, i) =>
    statusCounts({ session, analysis: analyses[i].data, missing: missing[i].data, disposal: disposal[i].data }),
  )
  const failed = [...analyses, ...missing, ...disposal].filter((q) => q.isError)
  const loading = [...analyses, ...missing, ...disposal].some((q) => q.isPending && q.fetchStatus !== 'idle')
  const [selected, setSelected] = useState<ShelfMarker | null>(null)
  const labels = sessions.map(sessionShortLabel)
  const [inspectedId, setInspectedId] = useState<number | null>(null)
  const active = ids.findIndex(id => id === inspectedId)
  const current = active < 0 ? sessions.length - 1 : active
  const inspect = (index: number) => setInspectedId(ids[index] ?? null)

  function moveCursor(event: React.KeyboardEvent) {
    switch (event.key) {
      case 'ArrowLeft': inspect(Math.max(0, current - 1)); break
      case 'ArrowRight': inspect(Math.min(sessions.length - 1, current + 1)); break
      case 'Home': inspect(0); break
      case 'End': inspect(sessions.length - 1); break
      case 'Escape': inspect(-1); break
      default: return
    }
    event.preventDefault()
  }

  return (
    <section className="home-card" aria-labelledby="home-trend-title">
      <div className="home-card-head home-trend-toolbar">
        <h3 id="home-trend-title" className="home-card-title">
          회차별 점검 추이
        </h3>
        <div className="home-trend-filters">
          <SearchSelect
            label="점검 추이 자료실"
            options={rooms.map((room) => ({ value: room.zone, label: formatRoomName(room) }))}
            value={zone}
            onChange={(next) => {
              onZoneChange(next)
              inspect(-1)
            }}
          />
          {available.length > 0 && (
            <select
              className="home-trend-count"
              aria-label="최근 점검 회차 수"
              value={sessions.length}
              disabled={limit === 1}
              onChange={(event) => {
                setCount(Number(event.target.value))
                inspect(-1)
              }}
            >
              {Array.from({ length: limit }, (_, i) => (
                <option key={i + 1} value={i + 1}>최근 {i + 1}개 회차</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {sessions.length === 0 ? (
        <p className="home-chart-empty">확정한 점검 회차가 없습니다</p>
      ) : (
        <>
          {failed.length > 0 && (
            <div className="home-notice" role="alert">
              <span>일부 회차의 결과를 불러오지 못했습니다</span>
              <button
                type="button"
                className="home-retry"
                disabled={failed.some((q) => q.isFetching)}
                onClick={() => failed.forEach((q) => void q.refetch())}
              >
                다시 시도
              </button>
            </div>
          )}

          <div className="home-trends" aria-busy={loading}>
            <div className="home-trend-grid home-trend-head" aria-hidden="true">
              <span>항목</span>
              <span className="home-trend-round" data-active={active >= 0}>
                {active >= 0 ? labels[active] : labels.length > 1 ? '추이' : '최근 점검'}
              </span>
              <span>{active >= 0 ? '선택' : '최근'}</span><span>직전 대비</span>
            </div>
            {LEGEND_MARKERS.map((marker) => {
              const values = counts.map((c) => c[marker])
              const label = marker === 'normal' ? '정상 배가' : MARKER_LABEL[marker]
              const expanded = selected === marker
              return (
                <div className={`home-trend home-trend--${marker}`} key={marker}>
                  <button type="button" className="home-trend-grid" aria-expanded={expanded}
                    onKeyDown={moveCursor} onBlur={() => inspect(-1)}
                    onClick={() => setSelected(expanded ? null : marker)}>
                    <span>{label}</span>
                    <TrendLine values={values} active={active} onInspect={inspect} />
                    {active >= 0 && <span className="home-sr-only">{sessions[active].sessionName} </span>}
                    <strong>{books(values[current])}</strong>
                    <span className="home-delta"><span className="home-sr-only">직전 대비 </span>{trendDelta(values.slice(0, current + 1))}</span>
                  </button>
                  {expanded && (
                    <div className="home-trend-detail" role="group" aria-label={label + ' 회차별 권수'}>
                      <div key={sessions.length} ref={showLatest} className="home-trend-scroll">
                        <div style={{ minWidth: sessions.length * 80 }}>
                          <div className="home-detail-line" aria-hidden="true"
                            onPointerMove={event => {
                              const { left, width } = event.currentTarget.getBoundingClientRect()
                              inspect(Math.floor((event.clientX - left) * sessions.length / width))
                            }}
                            onPointerLeave={() => inspect(-1)}>
                            <Suspense fallback={null}>
                              <TrendDetail values={values} active={active} />
                            </Suspense>
                          </div>
                          <div className="home-trend-dates">
                            {labels.map((date, i) => (
                              <span key={sessions[i].id} data-active={i === active}>{date}<span className="home-sr-only"> {books(values[i])}</span></span>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          <p className="home-trend-note">{labels.length > 1 ? labels[0] + ' – ' + labels[labels.length - 1] + ' · 항목별 최댓값 기준' : labels[0]}</p>

          <table className="home-sr-only">
            <caption>회차별 상태별 권수</caption>
            <thead>
              <tr>
                <th scope="col">회차</th>
                {LEGEND_MARKERS.map((m) => (
                  <th key={m} scope="col">
                    {MARKER_LABEL[m]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sessions.map((session, i) => (
                <tr key={session.id}>
                  <th scope="row">{session.sessionName}</th>
                  {LEGEND_MARKERS.map((m) => (
                    <td key={m}>{counts[i][m] === null ? '알 수 없음' : `${counts[i][m]}권`}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  )
}
