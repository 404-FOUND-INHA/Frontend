import MonitorShelf from '@/monitor/MonitorShelf'
import { useMonitor } from '@/monitor/useMonitor'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import BookActions from '../actions/BookActions'
import MissingSheet from '../actions/missing/MissingSheet'
import ShelfActionSheet from '../actions/ShelfActionSheet'
import { useActionSheet } from '../actions/useActionSheet'
import { useExpectedShelf } from '../actions/useExpectedShelf'
import { FailureNotice } from '../ShelfMapView'
import { PENDING_LOCATION_TEXT } from '../review/reviewView'
import { useReviewAccess } from '../review/useReviewAccess'
import type { ShelfMarker } from '../shelfMapModel'
import { shelfSummary, type ShelfMapStatus } from '../shelfMapText'
import type { DetailFocus } from '../shelfPaths'
import type { MapBasis, MapProblem } from '../useShelfRoundData'
import { FOCUS_NOT_FOUND_TEXT, resolveFocus } from './detailFocus'
import DisposalReview from './DisposalReview'
import ShelfViewer from './ShelfViewer'
import { BookInfoCard, DisposalList, MissingList, Sheet, UnlocatedList, type Step } from './ShelfSheets'
import { cycleNext, neighborOf } from './sceneView'
import type { ShelfBook, ShelfDetailModel } from './shelfDetailModel'
import { pendingPositionText } from './shelfDetailText'
import { browseOrder, type BrowseTarget } from './shelfLayout'
import { useShelfCamera } from './useShelfCamera'
import { useShelfDetail } from './useShelfDetail'
import './shelfDetail.css'

interface ShelfDetailViewProps {
  shelfId: number
  zone: string
  basis: MapBasis
  /** 기준 회차의 날짜 또는 상태 */
  dateText: string
  problems: MapProblem[]
  /** 들어오면서 고를 도서 */
  focus?: DetailFocus | null
}

type ShelfModel = Extract<ShelfDetailModel, { kind: 'shelf' }>

/**
 * 서가 하나의 상세. 서가나 기준 회차가 바뀌면 key로 새로 마운트해 선택과 보기 상태를 이어받지 않는다.
 */
export default function ShelfDetailView({
  shelfId,
  zone,
  basis,
  dateText,
  problems,
  focus = null,
}: ShelfDetailViewProps) {
  const { model, status, failures, retryFailed } = useShelfDetail({ shelfId, zone, basis, problems })

  if (model.kind === 'shelfNotFound') {
    return (
      <div className="shelf-map-state" role="alert">
        <p>이 점검의 서가 배치도에 없는 서가입니다.</p>
      </div>
    )
  }
  if (model.kind !== 'shelf' || !status) {
    return model.kind === 'pending' && model.status === 'loading' ? (
      <p className="shelf-map-state" role="status">
        서가 정보를 불러오는 중…
      </p>
    ) : (
      <div className="shelf-map-state" role="alert">
        <p>{model.kind === 'sessionMissing' ? '장서점검 회차를 찾을 수 없습니다.' : '서가 정보를 불러오지 못했습니다.'}</p>
        <button type="button" className="scan-detail-btn" onClick={retryFailed}>
          다시 시도
        </button>
      </div>
    )
  }

  return (
    <div className="shelf-detail">
      <FailureNotice failures={failures} />
      <ShelfDetailBoard model={model} status={status} basis={basis} dateText={dateText} focus={focus} />
    </div>
  )
}

/** 서가 위의 안내. 점검 상태와 건수는 위의 항목이 알리므로 여기서는 반복하지 않는다. */
function notesOf({ books, entry, observationStatus, disposal, expected }: ShelfModel, basis: MapBasis, monitor: boolean): string[] {
  const notes: string[] = []
  if (basis.status === 'ready' && basis.session.status !== 'COMPLETED') {
    notes.push('소재불명·폐기 검토 후보는 확정 후 산출됩니다.')
  }
  if (basis.status === 'ready' && basis.session.status === 'REVIEW') notes.push(PENDING_LOCATION_TEXT)
  if (expected.length > 0) notes.push(monitor
    ? '소재불명 도서의 예상 위치는 2D · 3D 보기에서 빨간 점선으로 표시됩니다.'
    : '빨간 점선은 소재불명 도서의 예상 배치 위치입니다.')
  if (entry.inspection === 'observed') {
    if (books === null) {
      notes.push(observationStatus === 'loading' ? '도서를 불러오는 중…' : '도서 목록을 확인할 수 없습니다.')
    } else if (books.length === 0) notes.push('표시할 도서가 없습니다.')
    else if (!monitor) notes.push('점검 결과는 가운데 단에만 표시됩니다.')
  }
  if (disposal?.observedFromOtherShelves) {
    notes.push(`다른 서가 소속 폐기 검토 도서 ${disposal.observedFromOtherShelves}권도 표시합니다.`)
  }
  return notes
}

type Panel =
  | BrowseTarget
  | { kind: 'missing' | 'disposal' }
  /** 서가에 자리가 없는 소재불명 후보, 이 서가에서 관측하지 않은 폐기 검토 후보 */
  | { kind: 'candidate' | 'disposalBook'; id: number }
  | null

function ShelfDetailBoard({
  model,
  status,
  basis,
  dateText,
  focus,
}: {
  model: ShelfModel
  status: ShelfMapStatus
  basis: MapBasis
  dateText: string
  focus: DetailFocus | null
}) {
  const monitor = useMonitor()
  const camera = useShelfCamera()
  const [panel, setPanel] = useState<Panel>(null)
  const [revealRequest, setRevealRequest] = useState(0)
  const stageRef = useRef<HTMLDivElement>(null)
  /** 서가 아래의 목록을 펼친 동안 지키는 서가 영역의 높이 */
  const [listStageHeight, setListStageHeight] = useState<number | null>(null)
  const [openUnlocated, setOpenUnlocated] = useState(false)
  const { entry, scene } = model
  const books = model.books ?? []
  const selected: ShelfBook | null =
    panel?.kind === 'book' ? (books.find((book) => book.observationId === panel.id) ?? null) : null
  const selectedCandidate =
    panel?.kind === 'expected' || panel?.kind === 'candidate'
      ? (model.missing?.find((candidate) => candidate.candidateId === panel.id) ?? null)
      : null
  /** 고른 후보의 예상 위치. 추정하지 못했거나 조치를 마친 후보는 null */
  const selectedExpected =
    model.expected.find(({ candidate }) => candidate.candidateId === selectedCandidate?.candidateId) ?? null
  const disposalBook =
    panel?.kind === 'disposalBook'
      ? (model.disposal?.assigned.find((book) => book.bookId === panel.id) ?? null)
      : null
  /** 소재불명 조치를 저장하는 중인가 */
  const [missingPending, setMissingPending] = useState(false)
  /** 직전 선택이 키보드로 누른 이전·다음이었으면 그 방향 */
  const [stepped, setStepped] = useState<Step | null>(null)
  const sessionId = basis.status === 'ready' ? basis.session.id : Number.NaN
  const review = useReviewAccess(basis)
  const action = useActionSheet(selected, basis.status === 'ready' && basis.session.status === 'REVIEW')
  const { pending, clearNotice } = action
  /** 아직 열지 못한 진입 대상. 조회를 마치면 한 번만 연다. */
  const [pendingFocus, setPendingFocus] = useState(focus)
  const [focusNotice, setFocusNotice] = useState<string | null>(null)
  /** 진입하며 고른 책의 카드가 조회를 마치며 커지는 동안, 책이 가려지지 않게 다시 옮긴다. */
  const [followCard, setFollowCard] = useState(false)
  const open = (next: Panel) => {
    // 저장·취소 중에는 다른 도서로 옮기거나 시트를 닫지 않는다.
    if (pending || missingPending) return
    // 직접 고른 뒤에는 진입 대상으로 되돌리지 않는다.
    setPendingFocus(null)
    setFocusNotice(null)
    setFollowCard(false)
    clearNotice()
    setStepped(null)
    setPanel(next)
  }
  const location = useExpectedShelf(selected)
  const selectExpected = (id: number) => open({ kind: 'expected', id })
  /** 서가에서 누르지 않고 고른다. 화면 밖의 도서면 서가를 옮겨 보여 준다. */
  const jumpTo = (target: BrowseTarget) => {
    open(target)
    setRevealRequest((count) => count + 1)
  }
  /** 서가에서 도서를 누른다. 조치 시트는 높아서 책을 가리므로, 시트가 열릴 책은 보이게 옮긴다. */
  const select = (id: number | null) => {
    if (id === null) return open(null)
    const acts =
      basis.status === 'ready' &&
      basis.session.status === 'REVIEW' &&
      books.some(
        (book) => book.observationId === id && book.observation.analysisStatus !== 'NORMAL' && !book.resolution,
      )
    if (acts) jumpTo({ kind: 'book', id })
    else open({ kind: 'book', id })
  }
  // 서가를 그린 뒤에 골라야 고른 책이 보이게 옮겨진다.
  const applyFocus = useEffectEvent(() => {
    const result = pendingFocus && resolveFocus(model, status, pendingFocus)
    if (!result) return
    if (result.kind === 'select') {
      jumpTo(result.target)
      setFollowCard(true)
    } else if (result.kind === 'candidate') open({ kind: 'candidate', id: result.candidateId })
    else if (result.kind === 'disposalBook') open({ kind: 'disposalBook', id: result.bookId })
    else {
      setPendingFocus(null)
      setFocusNotice(FOCUS_NOT_FOUND_TEXT)
    }
  })
  // 진입 대상은 외부(이동 기록)에서 받은 일회성 요청이라, 화면이 준비된 뒤의 effect에서 처리한다.
  // oxlint-disable-next-line react/set-state-in-effect
  useEffect(() => applyFocus())
  useEffect(() => {
    const card = followCard && stageRef.current?.querySelector('[data-shelf-cover]')
    if (!card) return
    const observer = new ResizeObserver(() => setRevealRequest((count) => count + 1))
    observer.observe(card)
    return () => observer.disconnect()
  }, [followCard])
  /** 소재불명 목록의 위치 보기 */
  const jumpToExpected = (id: number) => jumpTo({ kind: 'expected', id })
  const openCandidate = (id: number) => open({ kind: 'candidate', id })
  /** 폐기 검토 목록에서 고른 도서. 이 서가에서 관측했으면 서가의 그 도서를 고른다. */
  const openDisposal = (bookId: number) => {
    const observed = books.find((book) => book.disposalCandidate === true && book.book?.bookId === bookId)
    if (observed) jumpTo({ kind: 'book', id: observed.observationId })
    else open({ kind: 'disposalBook', id: bookId })
  }

  // 이전·다음은 서가에 놓인 순서를 따른다. 위치를 확인할 수 없는 후보는 서가에 없어 대상이 아니다.
  const order = browseOrder(scene)
  const current = order.find((target) => target.kind === panel?.kind && 'id' in panel && target.id === panel.id)
  const stepTo = (step: Step) => {
    const target = !pending && !missingPending && current && neighborOf(order, current, step === 'next' ? 1 : -1)
    if (!target) return null
    return (event?: { detail: number }) => {
      jumpTo(target)
      // 키보드로 눌렀을 때만 버튼의 키보드 위치를 이어 간다. 마우스와 터치는 옮기지 않는다.
      setStepped(event?.detail === 0 ? step : null)
    }
  }
  const steps = { onPrevious: stepTo('previous'), onNext: stepTo('next'), focusStep: stepped }

  /** 상태 항목을 누르면 할 일. 누를 것이 없으면 null */
  const actionOf = ({ marker, list }: { marker?: ShelfMarker; list?: 'missing' | 'disposal' }): (() => void) | null => {
    if (list === 'missing' && model.missing?.length) return () => open({ kind: 'missing' })
    if (list === 'disposal' && model.disposal?.assigned.length) return () => open({ kind: 'disposal' })
    if (marker === 'missing' && model.missing?.length) return () => open({ kind: 'missing' })
    if (marker === 'disposal' && model.disposal?.assigned.length) return () => open({ kind: 'disposal' })
    if (marker !== 'misplaced' && marker !== 'reviewRequired') return null
    const matching = books.filter((book) => book.appearance.markers.includes(marker)).map((book) => book.observationId)
    if (matching.length === 0) return null
    // 같은 항목을 다시 누르면 다음 도서로 간다.
    return () => jumpTo({ kind: 'book', id: cycleNext(matching, selected?.observationId ?? null)! })
  }

  const viewer = (
    <ShelfViewer
      camera={camera}
      label={`${entry.shelfCode} 서가 보기`}
      scene={scene}
      books={books}
      selectedId={selected?.observationId ?? null}
      onSelect={select}
      expected={model.expected}
      selectedCandidateId={selectedExpected?.candidate.candidateId ?? null}
      onSelectCandidate={selectExpected}
      revealRequest={revealRequest}
    />
  )

  const notes = notesOf(model, basis, monitor)
  const unlocated = model.unlocated?.length ? model.unlocated : null
  // 모바일에서는 조치 시트를 위해 안내를 감춘다. 모니터에서는 사진과 선택 영역의 위치를 유지한다.
  const acting = action.active
  const unlocatedOpen = !acting && unlocated !== null && openUnlocated
  // 펼친 목록이 서가를 밀어 줄이지 않도록, 펼치기 직전의 높이를 지키고 본문을 스크롤한다.
  const toggleUnlocated = () => {
    if (!unlocatedOpen) setListStageHeight(stageRef.current?.offsetHeight ?? null)
    setOpenUnlocated((value) => !value)
  }

  return (
    <>
      <div className="shelf-detail-head">
        <div className="shelf-detail-heading">
          <h2>{entry.shelfCode} 서가</h2>
          <p>{dateText}</p>
        </div>
        <ul className="shelf-chips" aria-label="서가 점검 현황">
          {shelfSummary(entry, status).map((item) => {
            const action = actionOf(item)
            const tone = item.marker ?? item.tone
            const content = (
              <>
                {item.marker && <span className={`shelf-swatch shelf-swatch--${item.marker}`} aria-hidden="true" />}
                {item.text}
              </>
            )
            const className = tone ? `shelf-chip shelf-chip--${tone}` : 'shelf-chip'
            return (
              <li key={item.text}>
                {action ? (
                  <button type="button" className={className} onClick={action}>
                    {content}
                  </button>
                ) : (
                  <span className={className}>{content}</span>
                )}
              </li>
            )
          })}
        </ul>
      </div>

      {(!acting || monitor) && notes.length > 0 && (
        <ul className="shelf-detail-notes">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}

      {!acting && (action.notice ?? focusNotice) && (
        <p className="review-notice" role="status">
          {action.notice ?? focusNotice}
        </p>
      )}

      <div
        ref={stageRef}
        className="shelf-stage"
        // 사용자가 서가나 카드를 조작하면 그 뒤로는 위치를 옮기지 않는다.
        onPointerDownCapture={() => setFollowCard(false)}
        onKeyDownCapture={() => setFollowCard(false)}
        style={unlocatedOpen && listStageHeight !== null ? { flex: `0 0 ${listStageHeight}px` } : undefined}
      >
        {monitor ? (
          <MonitorShelf sessionId={sessionId} shelfId={entry.shelfId} books={books} expected={model.expected}
            order={order} current={current} onChoose={jumpTo} onClear={() => open(null)}>
            {viewer}
          </MonitorShelf>
        ) : viewer}
        {selectedCandidate && (
          <MissingSheet
            key={`${sessionId}:${selectedCandidate.candidateId}`}
            sessionId={sessionId}
            candidate={selectedCandidate}
            position={selectedExpected}
            {...steps}
            onClose={() => open(null)}
            onPendingChange={setMissingPending}
          />
        )}
        {acting && location.book ? (
          <ShelfActionSheet
            sessionId={sessionId}
            shelfId={entry.shelfId}
            shelfCode={entry.shelfCode}
            book={location.book}
            location={location.location}
            action={action}
            access={review}
            {...steps}
            onClose={() => open(null)}
            onDone={action.finish}
          />
        ) : (
          location.book && (
            <BookInfoCard
              book={location.book}
              context={{ finalized: basis.status === 'ready' && basis.session.status === 'COMPLETED', status }}
              {...steps}
              onClose={() => open(null)}
            >
              <BookActions
                book={location.book}
                observedShelfCode={entry.shelfCode}
                location={location.location}
                access={review}
                onReopenReview={action.reopen}
              />
              {/* 확정한 회차의 폐기 검토 후보는 평가 점수와 사서 조치를 함께 보여 준다. */}
              {selected?.disposalCandidate === true &&
                selected.book &&
                basis.status === 'ready' &&
                basis.session.status === 'COMPLETED' && (
                  <DisposalReview
                    key={`${basis.session.id}:${selected.book.bookId}`}
                    sessionId={basis.session.id}
                    zone={basis.session.zone ?? ''}
                    bookId={selected.book.bookId}
                    shelfCode={entry.shelfCode}
                    detectedOrder={selected.observation.detectedOrder}
                    copyNumber={selected.bookDetail?.copyNumber ?? null}
                    relocated={Boolean(selected.resolution?.moved)}
                  />
                )}
            </BookInfoCard>
          )
        )}
        {panel?.kind === 'missing' && model.missing && (
          <MissingList
            candidates={model.missing}
            expected={model.expected}
            unlocated={model.unlocated}
            pendingText={pendingPositionText(model.observationStatus, status.reviews)}
            onShow={jumpToExpected}
            onSelect={openCandidate}
            onClose={() => setPanel(null)}
          />
        )}
        {panel?.kind === 'disposal' && model.disposal && (
          <DisposalList disposal={model.disposal} onSelect={openDisposal} onClose={() => setPanel(null)} />
        )}
        {disposalBook && basis.status === 'ready' && (
          <Sheet
            label="폐기 검토 도서"
            className="action-sheet"
            onClose={() => open(null)}
            head={<h3 className="action-title">{disposalBook.title}</h3>}
          >
            <div className="action-body">
              <p className="review-hint">
                {disposalBook.callNumber} · {entry.shelfCode} 서가 · 이 서가에서 관측하지 않은 도서입니다.
              </p>
              <DisposalReview
                key={`${basis.session.id}:${disposalBook.bookId}`}
                sessionId={basis.session.id}
                zone={basis.session.zone ?? ''}
                bookId={disposalBook.bookId}
                copyNumber={null}
              />
            </div>
          </Sheet>
        )}
      </div>

      {!acting && unlocated && (
        <UnlocatedList
          candidates={unlocated}
          open={unlocatedOpen}
          onToggle={toggleUnlocated}
          onSelect={openCandidate}
        />
      )}
    </>
  )
}
