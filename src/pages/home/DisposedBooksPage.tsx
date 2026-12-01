import { useId, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import Page from '@/components/common/Page'
import { SearchIcon } from '@/components/common/icons'
import { useAllDisposalDecisions } from '@/hooks/disposal/useDisposalDecisions'
import { useHomeRooms } from '@/hooks/home/homeQueries'
import DisposedBookItem from './DisposedBookItem'
import { DIRECT_ENTRY_STATE, isDirectEntry } from './disposedPaths'
import { DISPOSED_VISIBLE_STEP, disposedCountText, searchDisposed } from './disposedView'
import './home.css'

/**
 * 폐기 확정 도서 목록(홈의 폐기 확정 도서 카드의 상세보기). 자료실을 고르고 제목·청구기호·등록번호로 찾는다.
 * 고른 자료실은 주소(?zone=)에 남겨 뒤로 가기와 새로고침에도 유지한다. 없으면 전체 자료실이다.
 */
export default function DisposedBooksPage() {
  const navigate = useNavigate()
  const direct = isDirectEntry(useLocation())
  // 주소로 바로 들어왔으면 앱 안의 이전 화면이 없으므로 홈으로 간다(자료실을 바꾼 뒤에도 같다).
  const back = () => (direct ? navigate('/', { replace: true }) : navigate(-1))
  const [params, setParams] = useSearchParams()
  const zone = params.get('zone')?.trim() || undefined
  const [keyword, setKeyword] = useState('')
  const [visible, setVisible] = useState(DISPOSED_VISIBLE_STEP)
  const searchId = useId()

  const rooms = useHomeRooms()
  const query = useAllDisposalDecisions('DISPOSE', zone)
  const data = query.data
  const matched = data ? searchDisposed(data.items, keyword) : []

  const selectZone = (next: string | undefined) => {
    if (next === zone) return
    setParams(next ? { zone: next } : {}, { replace: true, state: direct ? DIRECT_ENTRY_STATE : undefined })
    setVisible(DISPOSED_VISIBLE_STEP)
  }
  // 주소로 들어온 자료실이 목록에 없어도(이름 변경 등) 칩으로 보여 준다.
  const zones = [...(rooms.data?.map((room) => room.zone) ?? [])]
  if (zone && !zones.includes(zone)) zones.push(zone)

  return (
    <Page title="폐기 확정 도서" tone="gray" onBack={back}>
      <div className="home disposed-page">
        <div className="disposed-controls">
          <div className="disposed-zones" role="group" aria-label="자료실 선택">
            {[undefined, ...zones].map((value) => (
              <button
                key={value ?? 'all'}
                type="button"
                className={value === zone ? 'disposed-zone disposed-zone--on' : 'disposed-zone'}
                aria-pressed={value === zone}
                onClick={() => selectZone(value)}
              >
                {value ?? '전체'}
              </button>
            ))}
          </div>
          {rooms.isError && (
            <p className="disposed-note" role="alert">
              자료실 목록을 불러오지 못했습니다.{' '}
              <button type="button" className="disposed-link" disabled={rooms.isFetching} onClick={() => void rooms.refetch()}>
                다시 시도
              </button>
            </p>
          )}
          <label className="disposed-search" htmlFor={searchId}>
            <SearchIcon size={18} />
            <input
              id={searchId}
              type="search"
              placeholder="제목, 청구기호, 등록번호로 검색"
              value={keyword}
              onChange={(event) => {
                setKeyword(event.target.value)
                setVisible(DISPOSED_VISIBLE_STEP)
              }}
            />
          </label>
        </div>

        <section className="home-card disposed-card" aria-labelledby="disposed-title">
          <div className="home-card-head">
            <h2 id="disposed-title" className="home-card-title">
              {zone ?? '전체 자료실'}
            </h2>
            <span className="home-card-meta" aria-live="polite">
              {data ? disposedCountText(data.total, matched.length, keyword) : ''}
            </span>
          </div>
          <p className="home-card-sub">사서가 폐기 대상으로 선정한 도서 (최근 확정 순)</p>

          {!data ? (
            query.isError ? (
              <div className="home-notice" role="alert">
                <span>폐기 확정 도서를 불러오지 못했습니다</span>
                <button type="button" className="home-retry" disabled={query.isFetching} onClick={() => void query.refetch()}>
                  {query.isFetching ? '불러오는 중…' : '다시 시도'}
                </button>
              </div>
            ) : (
              <p className="home-chart-empty">불러오는 중…</p>
            )
          ) : matched.length === 0 ? (
            <p className="home-chart-empty">
              {keyword.trim() && data.total > 0 ? '검색어와 일치하는 도서가 없습니다' : '폐기 확정된 도서가 없습니다'}
            </p>
          ) : (
            <>
              <ul className="home-disposed">
                {matched.slice(0, visible).map((item) => (
                  <DisposedBookItem key={item.decisionId} item={item} detailed showZone={!zone} />
                ))}
              </ul>
              {matched.length > visible && (
                <button
                  type="button"
                  className="disposed-more"
                  onClick={() => setVisible((count) => count + DISPOSED_VISIBLE_STEP)}
                >
                  더보기 ({matched.length - visible}권 남음)
                </button>
              )}
            </>
          )}
        </section>
      </div>
    </Page>
  )
}
