import { useRef, useState } from 'react'
import { FailureNotice } from '../ShelfMapView'
import type { ShelfMarker } from '../shelfMapModel'
import { shelfSummary, type ShelfMapStatus } from '../shelfMapText'
import type { MapBasis, MapProblem } from '../useShelfRoundData'
import DisposalReview from './DisposalReview'
import ShelfViewer from './ShelfViewer'
import { BookInfoCard, DisposalList, ExpectedBookCard, MissingList, UnlocatedList, type Step } from './ShelfSheets'
import { cycleNext, neighborOf } from './sceneView'
import type { ShelfBook, ShelfDetailModel } from './shelfDetailModel'
import { pendingPositionText } from './shelfDetailText'
import { browseOrder, type BrowseTarget } from './shelfLayout'
import { useShelfDetail } from './useShelfDetail'
import './shelfDetail.css'

interface ShelfDetailViewProps {
  shelfId: number
  zone: string
  basis: MapBasis
  /** 기준 회차의 날짜 또는 상태 */
  dateText: string
  problems: MapProblem[]
}

type ShelfModel = Extract<ShelfDetailModel, { kind: 'shelf' }>

/**
 * 서가 하나의 상세. 서가나 기준 회차가 바뀌면 key로 새로 마운트해 선택과 보기 상태를 이어받지 않는다.
 */
export default function ShelfDetailView({ shelfId, zone, basis, dateText, problems }: ShelfDetailViewProps) {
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
      <ShelfDetailBoard model={model} status={status} basis={basis} dateText={dateText} />
    </div>
  )
}

/** 서가 위의 안내. 점검 상태와 건수는 위의 항목이 알리므로 여기서는 반복하지 않는다. */
function notesOf({ books, entry, observationStatus, disposal, expected }: ShelfModel, basis: MapBasis): string[] {
  const notes: string[] = []
  if (basis.status === 'ready' && basis.session.status !== 'COMPLETED') {
    notes.push('소재불명·폐기 검토 후보는 확정 후 산출됩니다.')
  }
  if (expected.length > 0) notes.push('빨간 점선은 소재불명 도서의 예상 배치 위치입니다.')
  if (entry.inspection === 'observed') {
    if (books === null) {
      notes.push(observationStatus === 'loading' ? '도서를 불러오는 중…' : '도서 목록을 확인할 수 없습니다.')
    } else if (books.length === 0) notes.push('표시할 도서가 없습니다.')
    else notes.push('점검 결과는 가운데 단에만 표시됩니다.')
  }
  if (disposal?.observedFromOtherShelves) {
    notes.push(`다른 서가 소속 폐기 검토 도서 ${disposal.observedFromOtherShelves}권도 표시합니다.`)
  }
  return notes
}

type Panel = BrowseTarget | { kind: 'missing' | 'disposal' } | null

function ShelfDetailBoard({
  model,
  status,
  basis,
  dateText,
}: {
  model: ShelfModel
  status: ShelfMapStatus
  basis: MapBasis
  dateText: string
}) {
  const [panel, setPanel] = useState<Panel>(null)
  const [revealRequest, setRevealRequest] = useState(0)
  const stageRef = useRef<HTMLDivElement>(null)
  /** 확인 불가 목록을 펼친 동안 지키는 서가 영역의 높이. 접었으면 null */
  const [listStageHeight, setListStageHeight] = useState<number | null>(null)
  const { entry, scene } = model
  const books = model.books ?? []
  const selected: ShelfBook | null =
    panel?.kind === 'book' ? (books.find((book) => book.observationId === panel.id) ?? null) : null
  const selectedExpected =
    panel?.kind === 'expected'
      ? (model.expected.find(({ candidate }) => candidate.candidateId === panel.id) ?? null)
      : null
  /** 직전 선택이 키보드로 누른 이전·다음이었으면 그 방향 */
  const [stepped, setStepped] = useState<Step | null>(null)
  const open = (next: Panel) => {
    setStepped(null)
    setPanel(next)
  }
  const select = (id: number | null) => open(id === null ? null : { kind: 'book', id })
  const selectExpected = (id: number) => open({ kind: 'expected', id })
  /** 서가에서 누르지 않고 고른다. 화면 밖의 도서면 서가를 옮겨 보여 준다. */
  const jumpTo = (target: BrowseTarget) => {
    open(target)
    setRevealRequest((count) => count + 1)
  }
  /** 소재불명 목록의 위치 보기 */
  const jumpToExpected = (id: number) => jumpTo({ kind: 'expected', id })

  // 이전·다음은 서가에 놓인 순서를 따른다. 위치를 확인할 수 없는 후보는 서가에 없어 대상이 아니다.
  const order = browseOrder(scene)
  const current = order.find((target) => target.kind === panel?.kind && 'id' in panel && target.id === panel.id)
  const stepTo = (step: Step) => {
    const target = current && neighborOf(order, current, step === 'next' ? 1 : -1)
    if (!target) return null
    return (event?: { detail: number }) => {
      jumpTo(target)
      // 키보드로 눌렀을 때만 버튼의 키보드 위치를 이어 간다. 마우스와 터치는 옮기지 않는다.
      setStepped(event?.detail === 0 ? step : null)
    }
  }
  const steps = { onPrevious: stepTo('previous'), onNext: stepTo('next'), focusStep: stepped }

  /** 상태 항목을 누르면 할 일. 누를 것이 없으면 null */
  const actionOf = (marker: ShelfMarker | undefined): (() => void) | null => {
    if (marker === 'missing' && model.missing?.length) return () => open({ kind: 'missing' })
    if (marker === 'disposal' && model.disposal?.assigned.length) return () => open({ kind: 'disposal' })
    if (marker !== 'misplaced' && marker !== 'reviewRequired') return null
    const matching = books.filter((book) => book.appearance.markers.includes(marker)).map((book) => book.observationId)
    if (matching.length === 0) return null
    // 같은 항목을 다시 누르면 다음 도서로 간다.
    return () => jumpTo({ kind: 'book', id: cycleNext(matching, selected?.observationId ?? null)! })
  }

  const notes = notesOf(model, basis)
  const unlocated = model.unlocated?.length ? model.unlocated : null
  // 펼친 목록이 서가를 밀어 줄이지 않도록, 펼치기 직전의 높이를 지키고 본문을 스크롤한다.
  const toggleUnlocated = () =>
    setListStageHeight((height) => (height === null ? (stageRef.current?.offsetHeight ?? null) : null))

  return (
    <>
      <div className="shelf-detail-head">
        <div className="shelf-detail-heading">
          <h2>{entry.shelfCode} 서가</h2>
          <p>{dateText}</p>
        </div>
        <ul className="shelf-chips" aria-label="서가 점검 현황">
          {shelfSummary(entry, status).map((item) => {
            const action = actionOf(item.marker)
            const content = (
              <>
                {item.marker && <span className={`shelf-swatch shelf-swatch--${item.marker}`} aria-hidden="true" />}
                {item.text}
              </>
            )
            const className = item.marker ? `shelf-chip shelf-chip--${item.marker}` : 'shelf-chip'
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

      {notes.length > 0 && (
        <ul className="shelf-detail-notes">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}

      <div
        ref={stageRef}
        className="shelf-stage"
        style={unlocated && listStageHeight !== null ? { flex: `0 0 ${listStageHeight}px` } : undefined}
      >
        <ShelfViewer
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
        {selectedExpected && (
          <ExpectedBookCard position={selectedExpected} {...steps} onClose={() => setPanel(null)} />
        )}
        {selected && (
          <BookInfoCard
            book={selected}
            context={{ finalized: basis.status === 'ready' && basis.session.status === 'COMPLETED', status }}
            {...steps}
            onClose={() => setPanel(null)}
          >
            {/* 확정한 회차의 폐기 검토 후보는 평가 점수와 사서 조치를 함께 보여 준다. */}
            {selected.disposalCandidate === true &&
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
                />
              )}
          </BookInfoCard>
        )}
        {panel?.kind === 'missing' && model.missing && (
          <MissingList
            candidates={model.missing}
            expected={model.expected}
            unlocated={model.unlocated}
            pendingText={pendingPositionText(model.observationStatus, status.reviews)}
            onShow={jumpToExpected}
            onClose={() => setPanel(null)}
          />
        )}
        {panel?.kind === 'disposal' && model.disposal && (
          <DisposalList disposal={model.disposal} onClose={() => setPanel(null)} />
        )}
      </div>

      {unlocated && (
        <UnlocatedList candidates={unlocated} open={listStageHeight !== null} onToggle={toggleUnlocated} />
      )}
    </>
  )
}
