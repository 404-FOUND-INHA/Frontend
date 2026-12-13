import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { lazy, Suspense, useState } from 'react'
import { Link } from 'react-router-dom'
import { getCatalogStatistics } from '@/api/bookCatalog'
import Page from '@/components/common/Page'
import CountDistribution from '@/monitor/CountDistribution'
import { countShares } from '@/monitor/countShares'
import RoomDistribution from '@/monitor/RoomDistribution'
import { useMonitor } from '@/monitor/useMonitor'
import { ChevronRightIcon, PlusIcon, SettingsIcon } from '@/components/common/icons'
import { bookKeys } from '@/hooks/book/queryKeys'
import { useScanPermission } from '@/hooks/scan/useScanPermission'
import { formatRoomName } from '@/pages/scan/scanCreateForm'
import BookRegistrationDialog from '@/pages/settings/BookRegistrationDialog'
import type { CatalogStatistics } from '@/types/bookCatalog'
import { lifecycleLabels, loanLabels } from './bookText'
import { roomLink, roomName } from './dashboardRooms'
import './dashboard.css'

const CollectionRing = lazy(() => import('./CollectionRing'))
const statusColors = { NORMAL: 'var(--collection-blue)', MISSING: 'var(--red-9)', DAMAGED: 'var(--amber-9)', DISPOSED: 'var(--slate-9)' }
const loanColors = { AVAILABLE: '#1e9c88', ON_LOAN: '#3979d0', RESERVED: '#8e76cd', LOST: '#e66259' }
const number = (value: number) => value.toLocaleString('ko-KR')

function segments<T extends string>(labels: Record<T, string>, colors: Record<T, string>,
  values: { status: T; count: number }[], key: string) {
  return (Object.keys(labels) as T[]).map((status) => ({
    label: labels[status], color: colors[status], count: values.find((v) => v.status === status)?.count ?? 0,
    to: `/books/list?${key}=${status}`,
  }))
}

type Segments = ReturnType<typeof segments>

function Legend({ items, shares, active, onInspect }: {
  items: Segments
  shares?: string[] | null
  active?: number
  onInspect?: (index: number) => void
}) {
  return <div className="bd-legend">
    {items.map(({ label, color, count, to }, index) => (
      <Link key={label} to={to} data-active={active === index}
        onMouseEnter={() => onInspect?.(index)} onMouseLeave={() => onInspect?.(-1)}
        onFocus={() => onInspect?.(index)} onBlur={() => onInspect?.(-1)}>
        <i style={{ backgroundColor: color }} />{label}
        <strong>{number(count)}권</strong>
        {shares && <span className="bd-share">{shares[index]}</span>}
      </Link>
    ))}
  </div>
}

function CollectionChart({ statuses, total, showShares }: {
  statuses: Segments
  total: number
  showShares: boolean
}) {
  const shares = countShares(statuses.map(item => item.count), total)
  const [active, setActive] = useState(-1)
  const selected = statuses[active]
  return (
    <section className="bd-collection" aria-labelledby="bd-collection-title">
      <h2 id="bd-collection-title">장서 현황</h2>
      <div className="bd-overview">
        <div className="bd-ring">
          {shares && (
            <Suspense fallback={null}>
              <div className="bd-pie" aria-hidden="true">
                <CollectionRing items={statuses} active={active} onInspect={setActive} />
              </div>
            </Suspense>
          )}
          <Link to="/books/list" aria-label={`전체 도서 ${number(total)}권 목록`} onFocus={() => setActive(-1)}>
            <span>{selected?.label ?? '전체 도서'}</span>
            <strong>{number(selected?.count ?? total)}<small>권</small></strong>
          </Link>
        </div>
        <Legend items={statuses} shares={showShares ? shares : null} active={active} onInspect={setActive} />
      </div>
    </section>
  )
}

function RoomChart({ rooms }: Pick<CatalogStatistics, 'rooms'>) {
  const [expanded, setExpanded] = useState(false)
  const maximum = Math.max(1, ...rooms.map(room => room.count))
  return (
    <section className="bd-rooms">
      <h2>자료실별 도서</h2>
      {rooms.length === 0 && <p>등록된 도서가 없습니다.</p>}
      {(expanded ? rooms : rooms.slice(0, 5)).map(room => {
        const { zone, floorNo, count } = room
        const to = roomLink(room)
        const label = zone ? formatRoomName({ zone, floorNo }) : roomName(room)
        return (
          <Link key={to} to={to}>
            <span>{label}</span><strong>{number(count)}권</strong>
            <div className="bd-track">
              <motion.i initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} style={{ originX: 0, width: `${count / maximum * 100}%` }} />
            </div>
          </Link>
        )
      })}
      {rooms.length > 5 && <button onClick={() => setExpanded(!expanded)}>{expanded ? '접기' : '더 보기'}</button>}
    </section>
  )
}

function Charts({ data }: { data: CatalogStatistics }) {
  const monitor = useMonitor()
  const { counts, rooms } = data
  const evaluatedAt = counts.evaluatedAt?.slice(0, 10).replaceAll('-', '.')
  const statuses = segments(lifecycleLabels, statusColors, data.statuses, 'status')
  const loans = segments(loanLabels, loanColors, data.loans, 'loan')
  const collection = <CollectionChart statuses={statuses} total={counts.total} showShares={monitor} />
  if (monitor) {
    const candidate = { label: '폐기 후보', count: counts.candidates, color: '#d98936', to: '/books/list?view=CANDIDATE' }
    const confirmed = { label: '폐기 확정', count: counts.confirmed, color: '#526886', to: '/books/list?view=CONFIRMED' }
    return (
      <>
        <div className="bd-charts">
          {collection}
          <RoomDistribution rooms={rooms} total={counts.total} />
        </div>
        <section className="bd-breakdown">
          <div>
            <h2>폐기 검토</h2>
            {evaluatedAt && <span>최근 평가 {evaluatedAt}</span>}
          </div>
          <CountDistribution label="폐기 후보와 폐기 확정 도서의 비율"
            total={counts.candidates + counts.confirmed} groups={[candidate, confirmed]} />
        </section>
        <section className="bd-breakdown bd-circulation">
          <h2>대출 현황</h2>
          <Legend items={loans} />
        </section>
      </>
    )
  }

  return (
    <>
      {collection}
      <section>
        <div className="bd-heading">
          <h2>폐기 검토</h2>
          {evaluatedAt && <span>최근 평가 {evaluatedAt}</span>}
        </div>
        <div className="bd-decisions">
          <Link to="/books/list?view=CANDIDATE">폐기 후보<ChevronRightIcon size={16} /><strong>{number(counts.candidates)}<small>권</small></strong></Link>
          <Link to="/books/list?view=CONFIRMED">폐기 확정<ChevronRightIcon size={16} /><strong>{number(counts.confirmed)}<small>권</small></strong></Link>
        </div>
      </section>
      <RoomChart rooms={rooms} />
      <section className="bd-loans">
        <h2>대출 현황</h2>
        <div className="bd-track" aria-hidden="true">
          {loans.map(({ label, color, count }) => <i key={label} style={{ flexGrow: count, backgroundColor: color }} />)}
        </div>
        <Legend items={loans} />
      </section>
    </>
  )
}

export default function BooksDashboard() {
  const monitor = useMonitor()
  const [registerOpen, setRegisterOpen] = useState(false)
  const canRegister = useScanPermission().permission === 'allowed'
  const stats = useQuery({
    queryKey: [...bookKeys.catalog(), 'statistics'],
    queryFn: ({ signal }) => getCatalogStatistics(signal),
    staleTime: 0,
  })
  const settings = <Link className="pg-action catalog-settings" to="/books/settings" aria-label="평가 설정"><SettingsIcon size={20} />{monitor && '평가 설정'}</Link>
  const actions = (
    <div className="bd-actions">
      <Link to="/books/list">전체 도서 관리<ChevronRightIcon size={17} /></Link>
      {canRegister && <button onClick={() => setRegisterOpen(true)}><PlusIcon size={17} />새 도서 추가</button>}
    </div>
  )
  return (
    <Page title="도서 관리" tone="gray" right={<>{settings}{monitor && actions}</>} footer={!monitor && actions}>
      <div className="book-dashboard">
        {stats.isError && <p role="alert">통계 조회 실패 <button onClick={() => void stats.refetch()}>다시 시도</button></p>}
        {stats.data ? <Charts data={stats.data} /> : stats.isPending && <p role="status">불러오는 중…</p>}
      </div>
      {registerOpen && canRegister && <BookRegistrationDialog onClose={() => setRegisterOpen(false)} />}
    </Page>
  )
}
