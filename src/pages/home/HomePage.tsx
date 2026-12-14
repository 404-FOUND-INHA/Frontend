import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Page from '@/components/common/Page'
import {
  COMPLETED_SESSION_STATUSES,
  OPEN_SESSION_STATUSES,
  useCompletedSessions,
  useHomeRooms,
  useOpenSessions,
  useSessionListInvalidated,
} from '@/hooks/home/homeQueries'
import { latestFinalizedSession } from '@/hooks/scan/useLatestCompletedSession'
import { useScanPermission } from '@/hooks/scan/useScanPermission'
import { useLibraryPhotos } from '@/hooks/useLibraryPhotos'
import { useViewPreference } from '@/hooks/useViewPreference'
import { SESSION_STATUS_LABEL, STATUS_QUERY_PARAM } from '@/pages/scan/scanListView'
import { scanPaths } from '@/pages/scan/scanPaths'
import DisposedBooksCard from './DisposedBooksCard'
import TrendCard from './TrendCard'
import {
  createBlockedNote,
  formatCount,
  homeSummary,
  pickRoom,
  LIST_NOTE,
  finalizedRoomSessions,
  type HomeSummary,
} from './homeView'
import './home.css'

/** 점검 데이터를 기다리는 동안 배너도 준비한다. 실패하면 미리보기를 유지한다. */
function useHomeBanner() {
  const { photos, first } = useLibraryPhotos()
  const { src, preview } = photos[first]
  const [ready, setReady] = useState<string>()

  useEffect(() => {
    let active = true
    const image = new Image()
    image.fetchPriority = 'high'
    image.src = src
    void image.decode().then(() => {
      if (active) setReady(src)
    }, () => { /* 미리보기 유지 */ })
    return () => { active = false }
  }, [src])

  return {
    '--home-preview': `url("${preview}")`,
    '--home-library': ready ? `url("${ready}")` : 'none',
    '--home-preview-opacity': ready ? 0 : 1,
  } as CSSProperties
}

function HomeFrame({ children }: { children: ReactNode }) {
  return (
    <Page
      title="홈"
      tone="gray"
    >
      {children}
    </Page>
  )
}

/** 진행 현황과 폐기 확정은 전체 기준이고, 점검 추이만 선택한 자료실 기준이다. */
export default function HomePage() {
  const banner = useHomeBanner()
  const [trendZone, setTrendZone] = useViewPreference('home-trend-zone')
  const rooms = useHomeRooms()
  const completed = useCompletedSessions()
  const open = useOpenSessions()
  const openInvalidated = useSessionListInvalidated(OPEN_SESSION_STATUSES)
  const completedInvalidated = useSessionListInvalidated(COMPLETED_SESSION_STATUSES)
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

  const room = rooms.data.find((r) => r.zone === trendZone)
    ?? pickRoom(rooms.data, latestFinalizedSession(completed.data), open.data)
  const lists = [
    { query: open, sessions: open.data, invalidated: openInvalidated },
    { query: completed, sessions: completed.data, invalidated: completedInvalidated },
  ]
  const [openList, completedList] = lists.map(({ query, sessions, invalidated }) => ({
    sessions,
    invalidated,
    refetchError: query.isRefetchError,
    fetching: query.isFetching,
    paused: query.isPaused,
  }))
  const summary = homeSummary(openList, completedList)
  /** 최신으로 확인하지 못한 목록만 다시 받는다. 진행 중인 조회는 취소하거나 겹쳐 보내지 않는다. */
  const retry = () =>
    lists
      .filter(({ query, invalidated }) => query.isRefetchError || invalidated)
      .forEach(({ query }) => void query.refetch({ cancelRefetch: false }))

  return (
    <HomeFrame>
      <div className="home" style={banner}>
        <header className="home-head">
          <h2 className="home-title">장서점검 한눈에 보기</h2>
        </header>
        {summary.kind === 'progress' && (
          <ProgressCard {...summary} busy={open.isFetching || completed.isFetching} retry={retry} />
        )}
        {room && summary.kind === 'empty' && <EmptyHeroCard />}
        {room ? (
          <TrendCard
            sessions={finalizedRoomSessions(completed.data, room.zone)}
            rooms={rooms.data}
            zone={room.zone}
            onZoneChange={setTrendZone}
          />
        ) : (
          <div className="home-card">
            <p className="home-chart-empty">점검할 수 있는 자료실이 없습니다</p>
          </div>
        )}
        <DisposedBooksCard />
      </div>
    </HomeFrame>
  )
}

/** 장서점검 화면(회차 목록·생성) 바로가기 */
function HeroLink({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} className="home-cta">
      {label}
      <ArrowRight size={18} aria-hidden />
    </Link>
  )
}

const CREATE_LABEL = '새 점검 시작하기'

/** 새 점검 시작하기. 회차는 사서만 만들 수 있어 사서로 확인되기 전에는 연결하지 않는다. mock 모드는 확인하지 않는다. */
function CreateLink() {
  const access = useScanPermission()
  const note = createBlockedNote(access.permission)
  if (note === null) return <HeroLink to={scanPaths.create} label={CREATE_LABEL} />

  return (
    <>
      <p className="home-cta home-cta--disabled" aria-disabled="true">
        {CREATE_LABEL}
        <span className="home-cta-note">{note}</span>
      </p>
      {access.permission === 'failed' && (
        <div className="home-notice" role="alert">
          <span>권한을 확인하지 못했어요</span>
          <button type="button" className="home-retry" disabled={access.busy} onClick={access.retry}>
            {access.busy ? '확인 중…' : '다시 시도'}
          </button>
        </div>
      )}
    </>
  )
}

function EmptyHeroCard() {
  return (
    <section className="home-hero" aria-label="현재 점검">
      <p className="home-hero-name">아직 점검 이력이 없습니다</p>
      <p className="home-hero-sub">새 장서점검 회차를 만들어 점검을 시작해 보세요.</p>
      <CreateLink />
    </section>
  )
}

type ProgressCardProps = Extract<HomeSummary, { kind: 'progress' }> & { busy: boolean; retry: () => void }

/**
 * 전체 자료실의 완료 전 회차 수. 목록을 확인하지 못한 동안에는 개수를 대시로 보인다.
 * 회차 목록은 고정 주소라 이전 값에 기대지 않으므로 언제나 이동할 수 있고, 조회 전용이라 권한을 확인하지 않는다.
 */
function ProgressCard({ state, counts, busy, retry }: ProgressCardProps) {
  const stats = [
    { status: 'IN_PROGRESS', count: counts?.inProgress ?? null },
    { status: 'REVIEW', count: counts?.review ?? null },
  ] as const

  return (
    <section className="home-hero" aria-labelledby="home-progress-title">
      <h3 id="home-progress-title" className="home-card-title">
        장서점검 진행 현황
      </h3>
      <p className="home-hero-sub">전체 자료실 기준</p>

      <dl className="home-stats">
        {stats.map(({ status, count }) => (
          <div key={status} className="home-stat">
            <dt>
              <Link to={scanPaths.list + '?' + STATUS_QUERY_PARAM + '=' + (status === 'IN_PROGRESS' ? 'in-progress' : 'review')}>
                {SESSION_STATUS_LABEL[status]}<ArrowUpRight size={15} aria-hidden />
              </Link>
            </dt>
            <dd>
              <strong>{formatCount(count)}</strong>
              {count !== null && <span className="home-stat-unit">개</span>}
            </dd>
          </div>
        ))}
      </dl>

      {state === 'checking' && (
        <p className="home-hero-note" role="status">
          {LIST_NOTE.checking}
        </p>
      )}
      {state === 'failed' && (
        <div className="home-notice" role="alert">
          <span>{LIST_NOTE.failed}</span>
          <button type="button" className="home-retry" disabled={busy} onClick={retry}>
            {busy ? '불러오는 중…' : '다시 시도'}
          </button>
        </div>
      )}

      <HeroLink to={scanPaths.list} label="회차 목록 보기" />
    </section>
  )
}
