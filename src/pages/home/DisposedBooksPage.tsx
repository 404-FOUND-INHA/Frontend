import { SlidersHorizontal } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import Page from '@/components/common/Page'
import { SearchIcon } from '@/components/common/icons'
import { useAllDisposalDecisions } from '@/hooks/disposal/useDisposalDecisions'
import { useHomeRooms } from '@/hooks/home/homeQueries'
import DisposedBookItem from './DisposedBookItem'
import DisposedFilterDialog from './DisposedFilterDialog'
import { DIRECT_ENTRY_STATE, isDirectEntry } from './disposedPaths'
import {
  DISPOSED_SORTS,
  DISPOSED_VISIBLE_STEP,
  disposedCountText,
  disposedOptions,
  disposedTags,
  EMPTY_DISPOSED_FILTERS,
  readDisposedFilters,
  searchDisposed,
} from './disposedView'
import './home.css'

/** 자료실·상세 필터·정렬은 주소에 남기고 검색어는 한글 조합을 끊지 않도록 화면에서만 관리한다. */
export default function DisposedBooksPage() {
  const navigate = useNavigate()
  const direct = isDirectEntry(useLocation())
  // 주소로 바로 들어왔으면 앱 안의 이전 화면이 없으므로 홈으로 간다(자료실을 바꾼 뒤에도 같다).
  const back = () => (direct ? navigate('/', { replace: true }) : navigate(-1))
  const [params, setParams] = useSearchParams()
  const zone = params.get('zone')?.trim() || undefined
  const [keyword, setKeyword] = useState('')
  const [visible, setVisible] = useState(DISPOSED_VISIBLE_STEP)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const page = useRef<HTMLDivElement>(null)

  const rooms = useHomeRooms()
  const query = useAllDisposalDecisions('DISPOSE', zone)
  const data = query.data
  const filters = readDisposedFilters(params)
  const requestedSort = params.get('sort')
  const sort = requestedSort && Object.hasOwn(DISPOSED_SORTS, requestedSort) ? requestedSort : 'recent'
  const options = useMemo(() => disposedOptions(data?.items ?? []), [data])
  const tags = disposedTags(filters, options)
  const matched = data ? searchDisposed(data.items, keyword, filters, sort) : []
  const filtering = !!keyword.trim() || tags.length > 0

  function resetResults() {
    setVisible(DISPOSED_VISIBLE_STEP)
    page.current?.scrollIntoView({ block: 'start' })
  }

  function update(changes: Record<string, string>) {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next, { replace: true, flushSync: true, state: direct ? DIRECT_ENTRY_STATE : undefined })
    resetResults()
  }

  const selectZone = (next: string | undefined) => {
    if (next === zone) return
    // 서가와 회차 선택지는 자료실마다 다르다.
    update({ zone: next ?? '', shelf: '', session: '' })
  }
  // 주소로 들어온 자료실이 목록에 없어도(이름 변경 등) 칩으로 보여 준다.
  const zones = [...(rooms.data?.map((room) => room.zone) ?? [])]
  if (zone && !zones.includes(zone)) zones.push(zone)

  return (
    <Page title="폐기 확정 도서" tone="gray" onBack={back}>
      <div ref={page} className="home disposed-page">
        <div className="disposed-controls">
          <div className="disposed-rooms">
            <div className="disposed-zones" role="group" aria-label="자료실 선택">
              {[undefined, ...zones].map((value) => (
                <button
                  key={value ?? ''}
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
          </div>
          <div className="catalog-tools disposed-tools">
            <label className="disposed-search">
              <SearchIcon size={18} />
              <input
                aria-label="폐기 확정 도서 검색"
                type="search"
                placeholder="제목, 청구기호, 등록번호로 검색"
                value={keyword}
                onChange={(event) => {
                  setKeyword(event.target.value)
                  resetResults()
                }}
              />
            </label>
            <button type="button" className="filter-open" aria-haspopup="dialog" onClick={() => setFiltersOpen(true)}>
              <SlidersHorizontal size={17} aria-hidden />
              상세 필터{tags.length > 0 && <b>{tags.length}</b>}
            </button>
          </div>
        </div>

        <section className="home-card disposed-card" aria-labelledby="disposed-title">
          <div className="disposed-heading">
            <h2 id="disposed-title" className="home-card-title">
              {zone ?? '전체 자료실'}
            </h2>
            <span className="home-card-meta" aria-live="polite">
              {data ? disposedCountText(data.total, matched.length, keyword, tags.length > 0) : ''}
            </span>
            <select aria-label="폐기 확정 도서 정렬" value={sort}
              onChange={e => update({ sort: e.target.value === 'recent' ? '' : e.target.value })}>
              {Object.entries(DISPOSED_SORTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </div>
          {(filtering || zone || sort !== 'recent') && (
            <div className="catalog-tags disposed-tags">
              {tags.map(({ label, clear }) => (
                <button key={Object.keys(clear)[0]} type="button" onClick={() => update(clear)} aria-label={`${label} 해제`}>
                  {label}<span aria-hidden>×</span>
                </button>
              ))}
              <button type="button" className="disposed-reset" onClick={() => {
                setKeyword('')
                update({ ...EMPTY_DISPOSED_FILTERS, zone: '', sort: '' })
              }}>전체 초기화</button>
            </div>
          )}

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
              {filtering ? '조건에 맞는 도서가 없습니다' : '폐기 확정된 도서가 없습니다'}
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
      {filtersOpen && <DisposedFilterDialog filters={filters} options={options}
        onClose={() => setFiltersOpen(false)}
        onApply={(next) => {
          update(next)
          setFiltersOpen(false)
        }} />}
    </Page>
  )
}
