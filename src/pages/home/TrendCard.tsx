import { useSessionStatusQueries } from '@/hooks/home/homeQueries'
import { LEGEND_MARKERS, MARKER_LABEL } from '@/pages/shelf/shelfMapText'
import type { ScanSessionResponse } from '@/types/scan/api'
import {
  ISSUE_MARKERS,
  barHeight,
  chartMax,
  formatCount,
  sessionShortLabel,
  statusCounts,
  type StatusCounts,
} from './homeView'

/** 막대 영역의 높이(px) */
const PLOT_HEIGHT = 140

interface TrendCardProps {
  /** 오래된 순의 확정 회차(최대 3개) */
  sessions: ScanSessionResponse[]
  /** 기준 자료실의 표시 이름 */
  roomName: string
}

/** 최근 확정 회차의 상태 추이. 주요 막대는 정상, 보조 막대는 이상 장서(오배치·소재불명·검토 필요·폐기 검토)를 쌓는다. */
export default function TrendCard({ sessions, roomName }: TrendCardProps) {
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
  const max = chartMax(counts)

  return (
    <section className="home-card" aria-labelledby="home-trend-title">
      <div className="home-card-head">
        <h3 id="home-trend-title" className="home-card-title">
          회차별 상태 추이
        </h3>
        {sessions.length > 0 && <span className="home-card-meta">최근 {sessions.length}개 회차</span>}
      </div>
      <p className="home-card-room">{roomName}</p>
      <p className="home-card-sub">정기 점검의 정상 배가 권수와 이상 장서 추이</p>

      {sessions.length === 0 ? (
        <p className="home-chart-empty">확정한 점검 회차가 없습니다</p>
      ) : (
        <>
          <ul className="home-legend" aria-label="범례">
            {LEGEND_MARKERS.map((marker) => (
              <li key={marker}>
                <span className={`home-swatch home-swatch--${marker}`} aria-hidden="true" />
                {MARKER_LABEL[marker]}
              </li>
            ))}
          </ul>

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

          {/* 그림은 보조 기술에서 숨기고, 같은 값을 아래 표로 제공한다. */}
          <div className="home-chart" aria-hidden="true" data-loading={loading || undefined}>
            {sessions.map((session, i) => {
              const c = counts[i]
              const tooltip = LEGEND_MARKERS.map((m) => `${MARKER_LABEL[m]} ${formatCount(c[m])}`).join(' · ')
              return (
                <div key={session.id} className="home-col" title={`${sessionShortLabel(session)}: ${tooltip}`}>
                  <div className="home-bars" style={{ height: PLOT_HEIGHT }}>
                    <div className="home-bar-wrap">
                      <span className="home-bar-value">{formatCount(c.normal)}</span>
                      <span className="home-bar home-bar--normal" style={{ height: barHeight(c.normal, max, PLOT_HEIGHT) }} />
                    </div>
                    <div className="home-stack">
                      {ISSUE_MARKERS.map((marker) => {
                        const h = barHeight(c[marker], max, PLOT_HEIGHT)
                        return h > 0 ? (
                          <span key={marker} className={`home-seg home-swatch--${marker}`} style={{ height: h }} />
                        ) : null
                      })}
                    </div>
                  </div>
                  <span className="home-col-label">{sessionShortLabel(session)}</span>
                </div>
              )
            })}
          </div>
          <p className="home-chart-note">단위: 권 (주요 막대: 정상, 보조 막대: 이상 장서)</p>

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
