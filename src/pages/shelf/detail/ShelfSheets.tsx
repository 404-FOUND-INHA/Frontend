import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { ChevronDownIcon, ChevronRightIcon } from '@/components/common/icons'
import { MISSING_STATUS_LABEL } from '@/pages/scan/scanResultsView'
import type { MissingCandidateResponse } from '@/types/scan/missingCandidate'
import { CLOSED_STATUSES } from '../shelfMapModel'
import { MARKER_LABEL } from '../shelfMapText'
import type { ExpectedPosition } from './missingPosition'
import type { ShelfBook, ShelfDisposal } from './shelfDetailModel'
import { bookCardView, expectedPositionText, type CardContext, type Field } from './shelfDetailText'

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
            ) : (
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

interface ExpectedBookCardProps extends StepProps {
  position: ExpectedPosition
  onClose: () => void
}

/** 소재불명 후보 한 건의 예상 위치. 관측한 위치가 아니라 청구기호 순서로 추정한 자리다. */
export function ExpectedBookCard({ position, onClose, ...step }: ExpectedBookCardProps) {
  return (
    <Sheet
      label="소재불명 도서 정보"
      onClose={onClose}
      head={<MissingBadges status={position.candidate.status} />}
      actions={<StepButtons {...step} />}
    >
      <div aria-live="polite">
        <MissingBook candidate={position.candidate} />
        <div className="shelf-vision">
          <div className="shelf-vision-head">
            <h3>예상 위치 (청구기호 기준 추정)</h3>
          </div>
          <p className="shelf-expected">{expectedPositionText(position)}</p>
          <p className="shelf-sheet-empty">관측한 위치나 빈 자리가 아닙니다.</p>
        </div>
      </div>
    </Sheet>
  )
}

interface UnlocatedListProps {
  candidates: MissingCandidateResponse[]
  /** 도서 목록을 펼쳤는가 */
  open: boolean
  onToggle: () => void
}

/**
 * 예상 위치를 추정할 수 없는 소재불명 도서. 서가 안의 자리를 만들지 않고 서가 아래에 건수를 알리며,
 * 도서 정보는 목록을 펼쳤을 때만 보여 준다.
 */
export function UnlocatedList({ candidates, open, onToggle }: UnlocatedListProps) {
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
  /** 강조하고 보이는 곳으로 옮길 후보 */
  focusId?: number
  onClose: () => void
}

/** 강조한 항목을 목록의 보이는 곳으로 옮긴다. */
const revealItem = (element: HTMLLIElement | null) => element?.scrollIntoView({ block: 'nearest' })

const focusProps = (focused: boolean) =>
  focused ? { ref: revealItem, className: 'shelf-list-focus', 'aria-current': true } : {}

export function MissingList({
  candidates,
  expected = [],
  unlocated,
  pendingText,
  onShow,
  focusId,
  onClose,
}: MissingListProps) {
  const title = `${MARKER_LABEL.missing} ${candidates.length}권`
  const located = new Set(expected.map(({ candidate }) => candidate.candidateId))
  const unestimable = new Set(unlocated?.map(({ candidateId }) => candidateId))
  return (
    <Sheet label={title} onClose={onClose} head={<h3 className="shelf-list-title">{title}</h3>}>
      <p className="shelf-list-note">이 서가가 정상 배치 서가인데 발견하지 못한 도서입니다.</p>
      <ul className="shelf-list">
        {candidates.map(({ candidateId, book, status }) => (
          <li key={candidateId} {...focusProps(candidateId === focusId)}>
            <BookTitle title={book.title} callNumber={book.callNumber} />
            <div className="shelf-list-meta">
              <p>
                등록번호 {book.registrationNo} · {MISSING_STATUS_LABEL[status]}
              </p>
              {located.has(candidateId) ? (
                <button type="button" aria-label={`${book.title} 위치 보기`} onClick={() => onShow?.(candidateId)}>
                  위치 보기
                </button>
              ) : (
                !CLOSED_STATUSES.has(status) && (
                  <span>{unestimable.has(candidateId) ? '위치 추정 불가' : pendingText}</span>
                )
              )}
            </div>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}

const OBSERVED_TEXT = { true: '이번 점검에서 관측', false: '이번 점검에서 미관측', null: '관측 여부 확인 불가' }

export function DisposalList({
  disposal,
  focusId,
  onClose,
}: {
  disposal: ShelfDisposal
  /** 강조하고 보이는 곳으로 옮길 도서 ID */
  focusId?: number
  onClose: () => void
}) {
  const title = `${MARKER_LABEL.disposal} ${disposal.assigned.length}권`
  return (
    <Sheet label={title} onClose={onClose} head={<h3 className="shelf-list-title">{title}</h3>}>
      <p className="shelf-list-note">현재 서가가 이 서가인 후보입니다.</p>
      <ul className="shelf-list">
        {disposal.assigned.map((book) => (
          <li key={book.bookId} {...focusProps(book.bookId === focusId)}>
            <BookTitle title={book.title} callNumber={book.callNumber} />
            <p>{OBSERVED_TEXT[`${book.observedHere}`]}</p>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}
