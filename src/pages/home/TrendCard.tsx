import { useState } from 'react'
import type { ShelfMarker } from '@/pages/shelf/shelfMapModel'
import { useSessionStatusQueries } from '@/hooks/home/homeQueries'
import { LEGEND_MARKERS, MARKER_LABEL } from '@/pages/shelf/shelfMapText'
import type { ScanSessionResponse } from '@/types/scan/api'
import { sessionShortLabel, statusCounts, trendDelta, type StatusCounts } from './homeView'

const books = (value: number | null) => value === null ? '—' : value.toLocaleString('ko-KR') + '권'

/** 항목별 0~최댓값을 사용하며, 누락된 회차 양쪽의 점을 잇지 않는다. */
function TrendLine({ values, detail = false }: { values: (number | null)[]; detail?: boolean }) {
  const max = Math.max(1, ...values.map((v) => v ?? 0))
  const margin = detail ? 50 / values.length : 8
  const x = (i: number) => values.length === 1 ? '50%' : `${margin + (100 - 2 * margin) * i / (values.length - 1)}%`
  const y = (v: number) => detail ? 106 - 80 * v / max : 33 - 25 * v / max
  return (
    <svg className={detail ? 'home-detail-line' : 'home-mini-line'} aria-hidden="true" width="100%" height={detail ? 120 : 41}>
      {detail && [26, 66, 106].map((level) => (
        <line key={level} x1="5%" x2="95%" y1={level} y2={level} stroke="#dfe7f1" />
      ))}
      {values.map((value, i) => {
        const prev = values[i - 1]
        if (value === null || prev == null) return null
        return <line key={i} x1={x(i - 1)} x2={x(i)} y1={y(prev)} y2={y(value)} stroke="currentColor" strokeWidth="2.5" />
      })}
      {values.map((value, i) => (
        <g key={i}>
          {value !== null && <circle cx={x(i)} cy={y(value)} r={detail ? 4.5 : i === values.length - 1 ? 3.5 : 2.5} fill="currentColor" />}
          {detail && <text x={x(i)} y={value === null ? 66 : y(value) - 11} textAnchor="middle">{books(value)}</text>}
        </g>
      ))}
    </svg>
  )
}

interface TrendCardProps {
  /** 오래된 순의 확정 회차 전체 */
  sessions: ScanSessionResponse[]
  /** 기준 자료실의 표시 이름 */
  roomName: string
}

const MAX_TREND_SESSIONS = 10

function showLatest(element: HTMLDivElement | null) {
  if (element) element.scrollLeft = element.scrollWidth
}

export default function TrendCard({ sessions: available, roomName }: TrendCardProps) {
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

  return (
    <section className="home-card" aria-labelledby="home-trend-title">
      <div className="home-card-head home-trend-toolbar">
        <h3 id="home-trend-title" className="home-card-title">
          회차별 점검 추이
        </h3>
        {available.length > 0 && (
          <select
            className="home-trend-count"
            aria-label="최근 점검 회차 수"
            value={sessions.length}
            disabled={limit === 1}
            onChange={(event) => setCount(Number(event.target.value))}
          >
            {Array.from({ length: limit }, (_, i) => (
              <option key={i + 1} value={i + 1}>최근 {i + 1}개 회차</option>
            ))}
          </select>
        )}
      </div>
      <p className="home-card-room">{roomName}</p>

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
              <span>항목</span><span>{labels.length > 1 ? '추이' : '최근 점검'}</span><span>최근</span><span>직전 대비</span>
            </div>
            {LEGEND_MARKERS.map((marker) => {
              const values = counts.map((c) => c[marker])
              const label = marker === 'normal' ? '정상 배가' : MARKER_LABEL[marker]
              const expanded = selected === marker
              return (
                <div className={`home-trend home-trend--${marker}`} key={marker}>
                  <button type="button" className="home-trend-grid" aria-expanded={expanded}
                    onClick={() => setSelected(expanded ? null : marker)}>
                    <span>{label}</span>
                    <TrendLine values={values} />
                    <strong>{books(values[values.length - 1])}</strong>
                    <span className="home-delta"><span className="home-sr-only">직전 대비 </span>{trendDelta(values)}</span>
                  </button>
                  {expanded && (
                    <div className="home-trend-detail" role="group" aria-label={label + ' 회차별 권수'}>
                      <div key={sessions.length} ref={showLatest} className="home-trend-scroll">
                        <div style={{ minWidth: sessions.length * 80 }}>
                          <TrendLine values={values} detail />
                          <div className="home-trend-dates">
                            {labels.map((date, i) => (
                              <span key={sessions[i].id}>{date}<span className="home-sr-only"> {books(values[i])}</span></span>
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
