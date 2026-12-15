import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { ChevronDownIcon, ChevronRightIcon } from '@/components/common/icons'
import { MISSING_STATUS_LABEL } from '@/pages/scan/scanResultsView'
import type { MissingCandidateResponse } from '@/types/scan/missingCandidate'
import { CLOSED_STATUSES } from '../shelfMapModel'
import { MARKER_LABEL } from '../shelfMapText'
import type { DisposalState } from '../disposalState'
import type { ExpectedPosition } from './missingPosition'
import type { ShelfBook, ShelfDisposal } from './shelfDetailModel'
import { bookCardView, type CardContext, type Field } from './shelfDetailText'

// 서가 상세의 하단 카드와 서가 아래의 소재불명 정보. 선택한 도서의 정보와 후보 목록을 읽기 전용으로 보여 준다.

/** 서가 아래쪽에 겹치는 하단 카드의 틀. 조치 화면(actions/ActionSheet)도 쓴다. */
export function Sheet({
  label,
  className,
  head,
  actions,
  onClose,
  children,
}: {
  label: string
  className?: string
  head: ReactNode
  actions?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  return (
    <section
      className={className ? `shelf-sheet ${className}` : 'shelf-sheet'}
      data-shelf-cover=""
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}
    >
      <span className="shelf-sheet-handle" aria-hidden="true" />
      <div className="shelf-sheet-head">
        <div className="shelf-sheet-summary">{head}</div>
        <div className="shelf-sheet-actions">
          {actions}
          <button type="button" aria-label="닫기" onClick={onClose}>
            <ChevronDownIcon size={20} />
          </button>
        </div>
      </div>
      {children}
    </section>
  )
}

function Fields({ fields }: { fields: Field[] }) {
  return (
    <dl className="shelf-fields">
      {fields.map((field) => (
        <div key={field.label}>
          <dt>{field.label}</dt>
          <dd className={field.highlight ? 'shelf-field--highlight' : undefined}>{field.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function BookTitle({ title, callNumber }: { title: string; callNumber: string }) {
  return (
    <div className="shelf-book-title">
      <h3>{title}</h3>
      <p>{callNumber}</p>
    </div>
  )
}

export type Step = 'previous' | 'next'

/** 누른 이벤트의 detail은 키보드로 눌렀으면 0이다. */
type StepHandler = (event?: { detail: number }) => void

export interface StepProps {
  /** 서가에서 왼쪽·오른쪽에 놓인 도서(소재불명 예상 위치 포함)가 있으면 이동한다. 없으면 null */
  onPrevious: StepHandler | null
  onNext: StepHandler | null
  /** 키보드로 옮긴 방향. 카드를 새로 그리거나 그 방향의 끝에 닿아도 키보드 위치를 이어 간다. */
  focusStep?: Step | null
}

export function StepButtons({ onPrevious, onNext, focusStep }: StepProps) {
  const previous = useRef<HTMLButtonElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const canPrevious = onPrevious !== null
  const canNext = onNext !== null
  // 누른 방향의 끝에 닿았으면 반대 버튼이 이어받는다. 본문 위치는 서가의 위치 보정이 맡으므로 스크롤하지 않는다.
  useEffect(() => {
    if (!focusStep) return
    const useNext = focusStep === 'next' ? canNext : !canPrevious
    ;(useNext ? next : previous).current?.focus({ preventScroll: true })
  }, [focusStep, canPrevious, canNext])

  return (
    <>
      <button ref={previous} type="button" aria-label="이전 도서" disabled={!onPrevious} onClick={onPrevious ?? undefined}>
        <span className="shelf-flip">
          <ChevronRightIcon size={18} />
        </span>
      </button>
      <button ref={next} type="button" aria-label="다음 도서" disabled={!onNext} onClick={onNext ?? undefined}>
        <ChevronRightIcon size={18} />
      </button>
    </>
  )
}

interface BookInfoCardProps extends StepProps {
  book: ShelfBook
  context: CardContext
  onClose: () => void
  /** 카드 아래에 이어 붙일 내용. 검토·조치 화면에서 쓴다. */
  children?: ReactNode
}

export function BookInfoCard({ book, context, onClose, children, ...step }: BookInfoCardProps) {
  const view = bookCardView(book, context)
  return (
    <Sheet
      label="선택한 도서 정보"
      onClose={onClose}
      head={
        <>
          {view.statusLabel && <span className={`shelf-pill shelf-pill--${book.status}`}>{view.statusLabel}</span>}
          {book.resolution && <span className="shelf-order">조치 완료</span>}
          {view.disposalCandidate && <span className="shelf-pill shelf-pill--disposal">{MARKER_LABEL.disposal}</span>}
          {view.disposalSelected && <span className="shelf-pill shelf-pill--disposalSelected">폐기 대상</span>}
        </>
      }
      actions={<StepButtons {...step} />}
    >
      <div aria-live="polite">
        {view.identified && (
          <>
            <BookTitle title={view.identified.title} callNumber={view.identified.callNumber} />
            <Fields fields={view.identified.fields} />
          </>
        )}
        {view.vision && (
          <div className="shelf-vision">
            <div className="shelf-vision-head">
              <h3>Vision 인식 정보</h3>
              {view.vision.reason && <p>{view.vision.reason}</p>}
            </div>
            {view.vision.fields.length > 0 ? (
              <Fields fields={view.vision.fields} />
            ) : !view.matched && (
              <p className="shelf-sheet-empty">인식 정보 없음</p>
            )}
          </div>
        )}
        {view.matched && (
          <div className="shelf-matched">
            <p className="shelf-matched-label">자동 매칭 도서</p>
            <BookTitle title={view.matched.title} callNumber={view.matched.callNumber} />
            <Fields fields={[{ label: '등록번호', value: view.matched.registrationNo }]} />
          </div>
        )}
      </div>
      {children}
    </Sheet>
  )
}

function MissingBadges({ status }: { status: MissingCandidateResponse['status'] }) {
  return (
    <>
      <span className="shelf-pill shelf-pill--missing">{MARKER_LABEL.missing}</span>
      <span className="shelf-order">{MISSING_STATUS_LABEL[status]}</span>
    </>
  )
}

/** 소재불명 후보의 도서와 정상 배치 서가 */
function MissingBook({ candidate: { book, expectedShelfCode } }: { candidate: MissingCandidateResponse }) {
  return (
    <>
      <BookTitle title={book.title} callNumber={book.callNumber} />
      <Fields
        fields={[
          { label: '등록번호', value: book.registrationNo },
          { label: '정상 배치', value: expectedShelfCode ? `${expectedShelfCode} 서가` : '확인 불가' },
        ]}
      />
    </>
  )
}

interface UnlocatedListProps {
  candidates: MissingCandidateResponse[]
  /** 도서 목록을 펼쳤는가 */
  open: boolean
  onToggle: () => void
  /** 도서의 조치 카드를 연다. */
  onSelect?: (candidateId: number) => void
}

/**
 * 예상 위치를 추정할 수 없는 소재불명 도서. 서가 안의 자리를 만들지 않고 서가 아래에 건수를 알리며,
 * 도서 정보는 목록을 펼쳤을 때만 보여 준다.
 */
export function UnlocatedList({ candidates, open, onToggle, onSelect }: UnlocatedListProps) {
  const ref = useRef<HTMLElement>(null)
  const wasOpen = useRef(open)
  // 펼친 목록은 화면 아래에 생기므로 보이는 곳까지 본문을 옮기고, 접으면 본문의 맨 위로 돌아간다.
  // 낮은 화면은 접어도 본문이 화면보다 길어 브라우저가 맨 위로 되돌리지 않는다.
  useLayoutEffect(() => {
    if (wasOpen.current === open) return
    wasOpen.current = open
    if (open) ref.current?.scrollIntoView({ block: 'nearest' })
    else ref.current?.closest('.pg-scroll')?.scrollTo({ top: 0 })
  }, [open])

  return (
    <section ref={ref} className="shelf-unlocated" aria-labelledby="shelf-unlocated-title">
      <div className="shelf-unlocated-head">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 8h.01" strokeLinecap="round" />
        </svg>
        <h3 id="shelf-unlocated-title">소재불명 예상 위치 확인 불가 ({candidates.length}권)</h3>
      </div>
      <div className="shelf-unlocated-summary">
        <p className="shelf-unlocated-note">현재 점검 결과로는 해당 도서의 서가 내 예상 위치를 확인할 수 없습니다.</p>
        <button
          type="button"
          className="shelf-unlocated-toggle"
          aria-expanded={open}
          aria-controls="shelf-unlocated-books"
          onClick={onToggle}
        >
          {open ? '목록 접기' : '목록 보기'}
          <span className={open ? 'shelf-flip' : 'shelf-unlocated-arrow'}>
            <ChevronDownIcon size={16} />
          </span>
        </button>
      </div>
      <ul id="shelf-unlocated-books" hidden={!open}>
        {candidates.map((candidate) => (
          <li key={candidate.candidateId}>
            <div className="shelf-sheet-summary">
              <MissingBadges status={candidate.status} />
              <span className="shelf-pill shelf-unlocated-tag">서가 내 위치 추정 불가</span>
            </div>
            <MissingBook candidate={candidate} />
            <button
              type="button"
              className="shelf-unlocated-toggle shelf-unlocated-action"
              aria-label={`${candidate.book.title} 조치하기`}
              onClick={() => onSelect?.(candidate.candidateId)}
            >
              조치하기
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

interface MissingListProps {
  candidates: MissingCandidateResponse[]
  /** 예상 위치를 추정한 후보. 이 후보만 위치를 볼 수 있다. */
  expected?: readonly ExpectedPosition[]
  /** 판단을 마쳤지만 예상 위치를 추정할 수 없는 후보. 아직 판단하지 못했으면 null */
  unlocated: readonly MissingCandidateResponse[] | null
  /** 위의 두 목록에 없는 종결되지 않은 후보에 보여 줄 까닭 */
  pendingText: string
  onShow?: (candidateId: number) => void
  /** 위치를 볼 수 없는 후보와 조치를 마친 후보의 카드를 연다. */
  onSelect?: (candidateId: number) => void
  onClose: () => void
}

/** 아직 종결하지 않은 후보를 먼저, 조치를 마친 후보를 뒤에 둔다. 권수는 종결하지 않은 것만 센다. */
export function MissingList({
  candidates,
  expected = [],
  unlocated,
  pendingText,
  onShow,
  onSelect,
  onClose,
}: MissingListProps) {
  const open = candidates.filter((c) => !CLOSED_STATUSES.has(c.status))
  const closed = candidates.filter((c) => CLOSED_STATUSES.has(c.status))
  const title = `${MARKER_LABEL.missing} ${open.length}권`
  const located = new Set(expected.map(({ candidate }) => candidate.candidateId))
  const unestimable = new Set(unlocated?.map(({ candidateId }) => candidateId))
  return (
    <Sheet label={title} onClose={onClose} head={<h3 className="shelf-list-title">{title}</h3>}>
      <p className="shelf-list-note">
        이 서가가 정상 배치 서가인데 발견하지 못한 도서입니다.
        {closed.length > 0 && ` 조치를 마친 도서 ${closed.length}권은 아래에 있습니다.`}
      </p>
      <ul className="shelf-list">
        {[...open, ...closed].map(({ candidateId, book, status }) => {
          const done = CLOSED_STATUSES.has(status)
          const shows = !done && located.has(candidateId)
          return (
            <li key={candidateId}>
              <BookTitle title={book.title} callNumber={book.callNumber} />
              <div className="shelf-list-meta">
                <p>
                  등록번호 {book.registrationNo} · {MISSING_STATUS_LABEL[status]}
                  {!done && !shows && ` · ${unestimable.has(candidateId) ? '위치 추정 불가' : pendingText}`}
                </p>
                <button
                  type="button"
                  aria-label={`${book.title} ${shows ? '위치 보기' : done ? '기록 보기' : '조치하기'}`}
                  onClick={() => (shows ? onShow?.(candidateId) : onSelect?.(candidateId))}
                >
                  {shows ? '위치 보기' : done ? '기록 보기' : '조치하기'}
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </Sheet>
  )
}

const OBSERVED_TEXT = { true: '이번 점검에서 관측', false: '이번 점검에서 미관측', null: '관측 여부 확인 불가' }

const DISPOSAL_STATE_TEXT: Record<DisposalState, string> = {
  pending: '조치 전',
  selected: '폐기 대상',
  kept: '유지',
  unknown: '조치 확인 불가',
}

export function DisposalList({
  disposal,
  onSelect,
  onClose,
}: {
  disposal: ShelfDisposal
  /** 도서의 조치 카드를 연다. */
  onSelect?: (bookId: number) => void
  onClose: () => void
}) {
  const waiting = disposal.assigned.filter((book) => book.state === 'pending' || book.state === 'unknown')
  const title = `${MARKER_LABEL.disposal} ${waiting.length}권`
  return (
    <Sheet label={title} onClose={onClose} head={<h3 className="shelf-list-title">{title}</h3>}>
      <p className="shelf-list-note">현재 서가가 이 서가인 후보입니다.</p>
      <ul className="shelf-list">
        {[...waiting, ...disposal.assigned.filter((book) => !waiting.includes(book))].map((book) => {
          const action = book.state === 'selected' || book.state === 'kept' ? '기록 보기' : '조치하기'
          return (
            <li key={book.bookId}>
              <BookTitle title={book.title} callNumber={book.callNumber} />
              <div className="shelf-list-meta">
                <p>
                  {OBSERVED_TEXT[`${book.observedHere}`]} · {DISPOSAL_STATE_TEXT[book.state]}
                </p>
                <button type="button" aria-label={`${book.title} ${action}`} onClick={() => onSelect?.(book.bookId)}>
                  {action}
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </Sheet>
  )
}
