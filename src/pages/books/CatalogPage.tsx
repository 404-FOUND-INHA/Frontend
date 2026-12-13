import { SlidersHorizontal } from 'lucide-react'
import SearchSelect from '@/components/common/SearchSelect'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getCatalog } from '@/api/bookCatalog'
import { floorListOptions } from '@/api/shelfFloors'
import Page from '@/components/common/Page'
import { useMonitor } from '@/monitor/useMonitor'
import { CatalogTable } from '@/monitor/RecordTables'
import { ChevronRightIcon, PlusIcon, SearchIcon } from '@/components/common/icons'
import { useScanPermission } from '@/hooks/scan/useScanPermission'
import { bookKeys } from '@/hooks/book/queryKeys'
import { getNextScanSessionsPage } from '@/hooks/scan/useScanSessions'
import { useShelves } from '@/hooks/scan/useShelves'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { formatRoomName } from '@/pages/scan/scanCreateForm'
import BookRegistrationDialog from '@/pages/settings/BookRegistrationDialog'
import { roomParams } from '@/pages/shelf/shelfPaths'
import type { CatalogItem } from '@/types/bookCatalog'
import { useBack } from '@/pages/me/useBack'
import CatalogFilters from './CatalogFilters'
import { optionKey, readFilters, sortLabels } from './catalogFilterOptions'
import { callNumberText, lifecycleLabels, loanLabels } from './bookText'
import './catalog.css'

const SEARCH_DELAY_MS = 250

function BookRow({ book }: { book: CatalogItem }) {
  return (
    <li>
      <Link to={`/books/${book.id}`}>
        <div className="catalog-book">
          <strong>{book.title}</strong>
          <span>{callNumberText(book)} · {book.registrationNo}{book.publishedYear && ` · ${book.publishedYear}년`}</span>
        </div>
        <div className="catalog-location">
          {book.disposal && <span data-state={book.disposal}>{book.disposal === 'CANDIDATE' ? '폐기 후보' : '폐기 확정'}</span>}
          {book.lifecycleStatus !== 'NORMAL' && <span>{lifecycleLabels[book.lifecycleStatus]}</span>}
          {book.loanStatus !== 'AVAILABLE' && <span>{loanLabels[book.loanStatus]}</span>}
          {book.shelfCode ?? '서가 미지정'}
        </div>
        <ChevronRightIcon size={16} />
      </Link>
    </li>
  )
}

export default function CatalogPage() {
  const monitor = useMonitor()
  const back = useBack('/books')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [params, setParams] = useSearchParams()
  const [registerOpen, setRegisterOpen] = useState(false)
  const canRegister = useScanPermission().permission === 'allowed'
  const shelves = useShelves({ includeInactive: true })
  const floors = useQuery(floorListOptions)
  const rooms = new Map<string, { zone: string; floorNo: number | null }>()
  for (const { zone, floorNo } of [...(floors.data ?? []), ...(shelves.data ?? [])]) {
    if (zone) rooms.set(roomParams({ zone, floorNo }).toString(), { zone, floorNo })
  }
  const zone = params.get('zone')
  const floor = params.get('floor')
  const roomKey = zone ? roomParams({ zone, floorNo: floor ? Number(floor) : null }).toString() : ''
  const room = rooms.get(roomKey)
  const available = (shelves.data ?? []).filter((s) => !room || (s.zone === room.zone && s.floorNo === room.floorNo))
  const shelf = params.get('shelf') ?? ''
  const shelfId = available.find((s) => String(s.id) === shelf)?.id
  const unassigned = !room && shelf === 'none'
  const keyword = params.get('q') ?? ''
  const [draft, setDraft] = useState<string | null>(null)
  const [composing, setComposing] = useState(false)
  // 주소에 반영된 뒤에만 임시 입력을 비워 이전 검색어가 잠깐 나타나지 않게 한다.
  if (draft === keyword && !composing) setDraft(null)
  const input = draft ?? keyword
  const { value: debounced } = useDebouncedValue(input, input, SEARCH_DELAY_MS)
  // 한글은 마지막 글자가 조합 중이어도 입력을 멈추면 바로 검색할 수 있어야 한다.
  const term = (draft === null ? keyword : debounced).trim()
  const { tags, filter: advanced } = readFilters(params)
  const sort = optionKey(sortLabels, params.get('sort')) ?? 'RECENT'
  const filter = {
    zone: room?.zone, floorNo: room?.floorNo ?? undefined, shelfId, unassigned,
    ...advanced, sort, keyword: term || undefined,
  }
  const missingSelection = (roomKey && !room) || (shelf && !shelfId && !unassigned)
  const query = useInfiniteQuery({
    queryKey: [...bookKeys.catalog(), filter],
    queryFn: ({ pageParam, signal }) => getCatalog({ ...filter, page: pageParam }, signal),
    initialPageParam: 0,
    getNextPageParam: (last) => getNextScanSessionsPage(last.books),
    enabled: !missingSelection,
    staleTime: 0,
  })
  const update = useCallback((values: Record<string, string>) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    // 연달아 필터를 바꿔도 다음 입력은 직전 선택을 포함한 주소에서 시작한다.
    setParams(next, { replace: true, flushSync: true })
  }, [params, setParams])
  // 조합 중 주소를 바꾸면 브라우저의 한글 조합이 끊어진다.
  useEffect(() => {
    if (composing || draft === null) return
    const timer = window.setTimeout(() => update({ q: draft }), SEARCH_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [draft, composing, update])
  const total = !missingSelection ? query.data?.pages[0].books.totalElements : undefined
  const books = query.data?.pages.flatMap((p) => p.books.content) ?? []
  const addBook = canRegister && (
    <button type="button" className="catalog-add" onClick={() => setRegisterOpen(true)}>
      <PlusIcon size={18} />새 도서 추가
    </button>
  )

  return (
    <Page title="전체 도서 관리" tone="gray" onBack={back} right={monitor && addBook} footer={!monitor && addBook}>
      <div className="catalog">
        <div className="catalog-tools">
          <label className="catalog-search">
            <SearchIcon size={19} />
            <input type="search" value={input} aria-label="도서 검색" placeholder="제목, 저자, 청구기호, 등록번호"
              onChange={(event) => setDraft(event.currentTarget.value)}
              onCompositionStart={() => setComposing(true)}
              onCompositionEnd={(event) => {
                setDraft(event.currentTarget.value)
                setComposing(false)
              }} />
          </label>
          <button className="filter-open" onClick={() => setFiltersOpen(true)}>
            {monitor && <SlidersHorizontal size={17} aria-hidden />}
            상세 필터{tags.length > 0 && <b>{tags.length}</b>}
          </button>
        </div>
        <div className="catalog-filters">
          <SearchSelect label="자료실" value={roomKey}
            options={[
              { value: '', label: '전체 자료실' },
              ...Array.from(rooms, ([value, item]) => ({ value, label: formatRoomName(item) })),
            ]}
            onChange={value => {
              const selected = rooms.get(value)
              update({ zone: selected?.zone ?? '', floor: String(selected?.floorNo ?? ''), shelf: '' })
            }} />
          <SearchSelect label="서가" value={shelf} onChange={value => update({ shelf: value })}
            options={[
              { value: '', label: '전체 서가' },
              ...(!room ? [{ value: 'none', label: '서가 미지정' }] : []),
              ...available.map(s => ({ value: String(s.id), label: s.shelfCode })),
            ]} />
        </div>
        {shelves.isError && <p role="alert">서가 조회 실패 <button onClick={() => void shelves.refetch()}>다시 시도</button></p>}
        {tags.length > 0 && <div className="catalog-tags">
          {tags.map(([key, label]) => (
            <button key={key} onClick={() => update({ [key]: '' })} aria-label={`${label} 해제`}>
              {label}<span aria-hidden="true">×</span>
            </button>
          ))}
        </div>}
        <div className="catalog-result">
          <strong aria-live="polite">{total === undefined ? '–' : total.toLocaleString('ko-KR')}권</strong>
          {(input || keyword || tags.length > 0 || roomKey || shelf) && (
            <button onClick={() => {
              setDraft('')
              setParams(sort === 'RECENT' ? {} : { sort }, { replace: true, flushSync: true })
            }}>전체 초기화</button>
          )}
          <select aria-label="정렬" value={sort} onChange={(e) => update({ sort: e.target.value })}>
            {Object.entries(sortLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
        {missingSelection && !shelves.isPending && !floors.isPending ? (
          <p role="status">자료실과 서가를 다시 선택해 주세요. <button onClick={() => update({ zone: '', floor: '', shelf: '' })}>초기화</button></p>
        ) : query.isPending ? <p role="status">불러오는 중…</p> : (
          <>
            {books.length > 0 && (monitor
              ? <CatalogTable books={books} />
              : <ul className="catalog-list">{books.map((b) => <BookRow key={b.id} book={b} />)}</ul>)}
            {query.isError ? (
              <p role="alert">도서 조회 실패 <button onClick={() => void (query.isFetchNextPageError
                ? query.fetchNextPage() : query.refetch())}>다시 시도</button></p>
            ) : books.length === 0 ? <p role="status">해당하는 도서가 없습니다.</p> : query.hasNextPage && (
              <button className="catalog-more" disabled={query.isFetching}
                onClick={() => void query.fetchNextPage({ cancelRefetch: false })}>더 보기</button>
            )}
          </>
        )}
      </div>
      {filtersOpen && <CatalogFilters params={params} onClose={() => setFiltersOpen(false)}
        onApply={(changes) => { update(changes); setFiltersOpen(false) }} />}
      {canRegister && registerOpen && <BookRegistrationDialog onClose={() => setRegisterOpen(false)}
        initialShelfCode={available.find((s) => s.active && s.id === shelfId)?.shelfCode} />}
    </Page>
  )
}
