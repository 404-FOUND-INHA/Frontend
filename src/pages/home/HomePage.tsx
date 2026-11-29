import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Page from '@/components/common/Page'
import { apiMode } from '@/config/env'
import {
  useCompletedSessions,
  useHomeRooms,
  useOpenSessions,
  useReviewSummary,
  useSessionStatusQueries,
} from '@/hooks/home/homeQueries'
import { latestFinalizedSession } from '@/hooks/scan/useLatestCompletedSession'
import { formatRoomName } from '@/pages/scan/scanCreateForm'
import { SESSION_STATUS_LABEL } from '@/pages/scan/scanListView'
import ProfileButton from '@/pages/me/ProfileButton'
import { LEGEND_MARKERS, MARKER_LABEL } from '@/pages/shelf/shelfMapText'
import type { ScanSessionResponse } from '@/types/scan/api'
import DisposedBooksCard from './DisposedBooksCard'
import TrendCard from './TrendCard'
import { formatCount, heroAction, pickHeroSession, pickRoom, recentFinalizedSessions, statusCounts, type HeroAction } from './homeView'
import './home.css'

/** 오른쪽 화살표. 공통 아이콘을 늘리지 않기 위해 이 화면에만 둔다. */
function ArrowRight() {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M5 12h14M12.5 5.5 19 12l-6.5 6.5" />
    </svg>
  )
}

function HomeFrame({ children }: { children: ReactNode }) {
  return (
    <Page
      title="홈"
      tone="gray"
      right={<ProfileButton />}
    >
      {children}
    </Page>
  )
}

/** 홈: 기준 자료실의 현재 회차 요약과 최근 확정 회차의 상태 추이 */
export default function HomePage() {
  const rooms = useHomeRooms()
  const completed = useCompletedSessions()
  const open = useOpenSessions()
  const queries = [rooms, completed, open]

  if (!rooms.data || !completed.data || !open.data) {
    const failed = queries.some((q) => q.isError)
    const busy = queries.some((q) => q.isFetching)
    return (
      <HomeFrame>
        {failed ? (
          <div className="home-state">
            <p>점검 현황을 불러오지 못했습니다</p>
            <button
              type="button"
              className="home-retry"
              disabled={busy}
              onClick={() => queries.filter((q) => q.isError).forEach((q) => void q.refetch())}
            >
              {busy ? '불러오는 중…' : '다시 시도'}
            </button>
          </div>
        ) : (
          <p className="home-state">불러오는 중…</p>
        )}
      </HomeFrame>
    )
  }

  const room = pickRoom(rooms.data, latestFinalizedSession(completed.data), open.data)
  if (!room) {
    return (
      <HomeFrame>
        <p className="home-state">점검할 수 있는 자료실이 없습니다</p>
      </HomeFrame>
    )
  }

  const hero = pickHeroSession(room.zone, open.data, latestFinalizedSession(completed.data, room.zone))
  const trend = recentFinalizedSessions(completed.data, room.zone)

  return (
    <HomeFrame>
      <div className="home">
        <header className="home-head">
          <h2 className="home-title">장서점검 한눈에 보기</h2>
          <p className="home-room">{formatRoomName(room)}</p>
        </header>
        {hero ? <HeroCard key={hero.id} session={hero} /> : <EmptyHeroCard />}
        <TrendCard sessions={trend} />
        <DisposedBooksCard zone={room.zone} />
      </div>
    </HomeFrame>
  )
}

/**
 * 회차 바로가기. 장서점검 화면(회차 생성·상세)은 아직 Mock만 읽으므로, http 모드에서는 Backend 회차를 Mock 화면으로
 * 잇지 않는다(없는 회차이거나 ID가 같은 다른 회차가 보인다). 장서점검 화면이 연동되면 이 분기를 없앤다.
 */
function HeroLink({ action }: { action: HeroAction }) {
  if (apiMode() === 'http') {
    return (
      <p className="home-cta home-cta--disabled" aria-disabled="true">
        {action.label}
        <span className="home-cta-note">장서점검 화면 연동 후 이용할 수 있어요</span>
      </p>
    )
  }
  return (
    <Link to={action.to} className="home-cta">
      {action.label}
      <ArrowRight />
    </Link>
  )
}

function EmptyHeroCard() {
  const action = heroAction(null)
  return (
    <section className="home-hero" aria-label="현재 점검">
      <p className="home-hero-name">아직 점검 이력이 없습니다</p>
      <p className="home-hero-sub">새 장서점검 회차를 만들어 점검을 시작해 보세요.</p>
      <HeroLink action={action} />
    </section>
  )
}

function HeroCard({ session }: { session: ScanSessionResponse }) {
  const finalized = session.status === 'COMPLETED'
  const { analyses, missing, disposal } = useSessionStatusQueries([session.id], [finalized])
  const reviews = useReviewSummary(session.status === 'REVIEW' ? session.id : Number.NaN)
  const [analysis, missingQuery, disposalQuery] = [analyses[0], missing[0], disposal[0]]

  const counts = statusCounts({ session, analysis: analysis.data, missing: missingQuery.data, disposal: disposalQuery.data })
  const action = heroAction(session, reviews.data?.remaining)
  const failed = [analysis, missingQuery, disposalQuery, reviews].filter((q) => q.isError)
  const total = session.processingStage === 'ANALYSIS_DONE' ? analysis.data?.counts.total : undefined
  const badge = session.status === 'IN_PROGRESS' ? 'in-progress' : session.status === 'REVIEW' ? 'review' : 'completed'

  return (
    <section className="home-hero" aria-labelledby="home-hero-name">
      <div className="home-hero-top">
        <span className={`home-badge home-badge--${badge}`}>{SESSION_STATUS_LABEL[session.status]}</span>
        <span className="home-hero-total">
          {session.processingStage !== 'ANALYSIS_DONE'
            ? '촬영 결과 수신 전'
            : total === undefined
              ? '전체 관측 —'
              : `전체 관측 ${total}권`}
        </span>
      </div>
      <h3 id="home-hero-name" className="home-hero-name">
        {session.sessionName}
      </h3>

      <dl className="home-stats">
        {LEGEND_MARKERS.map((marker) => (
          <div key={marker} className="home-stat">
            <dt>
              <span className={`home-swatch home-swatch--${marker}`} aria-hidden="true" />
              {MARKER_LABEL[marker]}
            </dt>
            <dd>
              <strong>{formatCount(counts[marker])}</strong>
              {counts[marker] !== null && <span className="home-stat-unit">권</span>}
            </dd>
          </div>
        ))}
      </dl>
      {!finalized && <p className="home-hero-note">소재불명·폐기 검토는 회차를 확정한 뒤에 산출됩니다.</p>}

      {failed.length > 0 && (
        <div className="home-notice" role="alert">
          <span>일부 정보를 불러오지 못했습니다</span>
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

      <HeroLink action={action} />
    </section>
  )
}
