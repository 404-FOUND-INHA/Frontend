import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getCatalogStatistics } from '@/api/bookCatalog'
import Page from '@/components/common/Page'
import { ChevronRightIcon, PlusIcon, SettingsIcon } from '@/components/common/icons'
import { bookKeys } from '@/hooks/book/queryKeys'
import { useScanPermission } from '@/hooks/scan/useScanPermission'
import { formatRoomName } from '@/pages/scan/scanCreateForm'
import BookRegistrationDialog from '@/pages/settings/BookRegistrationDialog'
import { roomParams } from '@/pages/shelf/shelfPaths'
import type { CatalogStatistics } from '@/types/bookCatalog'
import { lifecycleLabels, loanLabels } from './bookText'
import './dashboard.css'

const statusColors = { NORMAL: '#2465b7', MISSING: '#e66259', DAMAGED: '#efa83c', DISPOSED: '#9caec4' }
const loanColors = { AVAILABLE: '#1e9c88', ON_LOAN: '#3979d0', RESERVED: '#8e76cd', LOST: '#e66259' }
const number = (value: number) => value.toLocaleString('ko-KR')

function segments<T extends string>(labels: Record<T, string>, colors: Record<T, string>,
  values: { status: T; count: number }[], key: string) {
  return (Object.keys(labels) as T[]).map((status) => ({
    label: labels[status], color: colors[status], count: values.find((v) => v.status === status)?.count ?? 0,
    to: `/books/list?${key}=${status}`,
  }))
}

function Legend({ items }: { items: ReturnType<typeof segments> }) {
  return <div className="bd-legend">
    {items.map(({ label, color, count, to }) => (
      <Link key={label} to={to}>
        <i style={{ backgroundColor: color }} />{label}
        <strong>{number(count)}권</strong>
      </Link>
    ))}
  </div>
}

function RoomChart({ rooms }: Pick<CatalogStatistics, 'rooms'>) {
  const [expanded, setExpanded] = useState(false)
  const maximum = rooms[0]?.count ?? 0
  return (
    <section className="bd-rooms">
      <h2>자료실별 도서</h2>
      {rooms.length === 0 && <p>등록된 도서가 없습니다.</p>}
      {(expanded ? rooms : rooms.slice(0, 5)).map(({ zone, floorNo, shelfId, shelfCode, count }) => {
        const params = zone ? roomParams({ zone, floorNo }) : new URLSearchParams({ shelf: String(shelfId ?? 'none') })
        const label = zone ? formatRoomName({ zone, floorNo }) : shelfCode ?? '서가 미지정'
        return (
          <Link key={params.toString()} to={`/books/list?${params}`}>
            <span>{label}</span><strong>{number(count)}권</strong>
            <div className="bd-track"><i style={{ width: `${count / maximum * 100}%` }} /></div>
          </Link>
        )
      })}
      {rooms.length > 5 && <button onClick={() => setExpanded(!expanded)}>{expanded ? '접기' : '더 보기'}</button>}
    </section>
  )
}

function Charts({ data }: { data: CatalogStatistics }) {
  const { counts, rooms } = data
  const statuses = segments(lifecycleLabels, statusColors, data.statuses, 'status')
  const loans = segments(loanLabels, loanColors, data.loans, 'loan')
  const stops: string[] = []
  let start = 0
  for (const { color, count } of statuses) {
    const end = start + count / (counts.total || 1) * 100
    stops.push(`${color} ${start}% ${end}%`)
    start = end
  }
  return (
    <>
      <section>
        <h2>장서 현황</h2>
        <div className="bd-overview">
          <Link to="/books/list" className="bd-ring" style={{ background: counts.total ? `conic-gradient(${stops.join(',')})` : undefined }}>
            <span>전체 도서<strong>{number(counts.total)}<small>권</small></strong></span>
          </Link>
          <Legend items={statuses} />
        </div>
      </section>
      <section>
        <div className="bd-heading">
          <h2>폐기 검토</h2>
          {counts.evaluatedAt && <span>최근 평가 {counts.evaluatedAt.slice(0, 10).replaceAll('-', '.')}</span>}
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
  const [registerOpen, setRegisterOpen] = useState(false)
  const canRegister = useScanPermission().permission === 'allowed'
  const stats = useQuery({
    queryKey: [...bookKeys.catalog(), 'statistics'],
    queryFn: ({ signal }) => getCatalogStatistics(signal),
    staleTime: 0,
  })
  const settings = <Link className="pg-action catalog-settings" to="/books/settings" aria-label="평가 설정"><SettingsIcon /></Link>
  const footer = (
    <div className="bd-actions">
      <Link to="/books/list">전체 도서 관리<ChevronRightIcon size={17} /></Link>
      {canRegister && <button onClick={() => setRegisterOpen(true)}><PlusIcon size={17} />새 도서 추가</button>}
    </div>
  )
  return (
    <Page title="도서 관리" tone="gray" right={settings} footer={footer}>
      <div className="book-dashboard">
        {stats.isError && <p role="alert">통계 조회 실패 <button onClick={() => void stats.refetch()}>다시 시도</button></p>}
        {stats.data ? <Charts data={stats.data} /> : stats.isPending && <p role="status">불러오는 중…</p>}
      </div>
      {registerOpen && canRegister && <BookRegistrationDialog onClose={() => setRegisterOpen(false)} />}
    </Page>
  )
}
