import type { ReviewResult } from '@/types/scan/review'
import type { ShelfBook } from '../detail/shelfDetailModel'
import type { StepProps } from '../detail/ShelfSheets'
import { bookStatusLabel } from '../detail/shelfDetailText'
import ReviewSheet from '../review/ReviewSheet'
import { ReviewAccessNotice } from '../review/ReviewParts'
import type { ReviewAccessState } from '../review/useReviewAccess'
import VisionInfo from '../review/VisionInfo'
import ActionSheet, { type StatusTone } from './ActionSheet'
import MisplacedSheet from './misplaced/MisplacedSheet'
import type { useActionSheet } from './useActionSheet'
import type { ShelfLocation } from './useExpectedShelf'

interface ShelfActionSheetProps extends StepProps {
  sessionId: number
  shelfId: number
  shelfCode: string
  /** 정상 배치 정보를 채운 고른 도서 */
  book: ShelfBook
  location: ShelfLocation | null
  action: ReturnType<typeof useActionSheet>
  access: ReviewAccessState
  onClose: () => void
  onDone: (result: ReviewResult | undefined) => void
}

/** 고른 도서의 지금 상태 배지 */
function statusBadge(book: ShelfBook): { text: string; tone: StatusTone } {
  const tone = ({ REVIEW_REQUIRED: 'review', MISPLACED: 'misplaced', NORMAL: 'normal', UNCONFIRMED: 'neutral' } as const)[
    book.status
  ]
  return { text: bookStatusLabel(book), tone }
}

/** 조치 대상 도서의 시트를 고른다: 사서 검토, 오배치 조치, 검토 결과를 확인하지 못한 상태. */
export default function ShelfActionSheet({
  sessionId,
  shelfId,
  shelfCode,
  book,
  location,
  action,
  access,
  onClose,
  onDone,
  ...step
}: ShelfActionSheetProps) {
  const { form } = action
  const status = statusBadge(book)
  const misplaced = book.status === 'MISPLACED'

  if (form?.mode === 'review') {
    return (
      <ReviewSheet
        key={`${form.observation.observationId}:${form.formSession}:${form.generation}`}
        sessionId={sessionId}
        shelfId={shelfId}
        shelfCode={shelfCode}
        target={form}
        currentReview={action.current}
        status={status}
        access={access}
        notice={action.notice}
        onBackToMisplaced={misplaced ? () => action.restart('misplaced') : undefined}
        onClose={onClose}
        onReload={() => action.restart('review')}
        onDone={onDone}
        onPendingChange={action.setPending}
        {...step}
      />
    )
  }
  // 저장을 마치는 동안에는 도서가 이미 정상이 된 뒤에도 시트를 유지한다.
  if (form && (misplaced || (form.mode === 'misplaced' && action.pending))) {
    return (
      <MisplacedSheet
        key={`${form.observation.observationId}:${form.formSession}:${form.generation}`}
        sessionId={sessionId}
        shelfId={shelfId}
        shelfCode={shelfCode}
        book={book}
        location={location}
        formSession={form.formSession}
        baseReview={form.baseReview}
        access={access}
        notice={action.notice}
        onClose={onClose}
        onReload={() => action.restart('misplaced')}
        onEditReview={() => action.restart('review')}
        onCancelReview={() => action.restart('review', true)}
        onPendingChange={action.setPending}
        {...step}
      />
    )
  }
  return (
    <ActionSheet status={status} notice={action.notice} onClose={onClose} {...step}>
      <VisionInfo sessionId={sessionId} shelfCode={shelfCode} observation={book.observation} />
      <p className="review-hint">
        {book.actionUnknown ? '조치 결과' : '검토 결과'}를 확인하지 못해 조치할 수 없습니다.
      </p>
      <ReviewAccessNotice state={access} />
    </ActionSheet>
  )
}
