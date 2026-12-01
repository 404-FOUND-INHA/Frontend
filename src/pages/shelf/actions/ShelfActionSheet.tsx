import type { ReviewResult } from '@/types/scan/review'
import type { ShelfBook } from '../detail/shelfDetailModel'
import type { StepProps } from '../detail/ShelfSheets'
import { BOOK_STATUS_LABEL } from '../detail/shelfDetailText'
import ReviewSheet from '../review/ReviewSheet'
import { ReviewAccessNotice } from '../review/ReviewParts'
import { FINAL_STATUS_LABEL } from '../review/reviewView'
import type { ReviewAccessState } from '../review/useReviewAccess'
import VisionInfo from '../review/VisionInfo'
import ActionSheet, { type StatusTone } from './ActionSheet'
import MisplacedSheet from './misplaced/MisplacedSheet'
import type { useActionSheet, ActionSubject } from './useActionSheet'
import type { ShelfLocation } from './useExpectedShelf'

interface ShelfActionSheetProps extends StepProps {
  sessionId: number
  shelfId: number
  shelfCode: string
  subject: ActionSubject
  /** 정상 배치 정보를 채운 고른 도서. 서가에 없는 관측이면 null */
  book: ShelfBook | null
  location: ShelfLocation | null
  action: ReturnType<typeof useActionSheet>
  access: ReviewAccessState
  onClose: () => void
  onDone: (result: ReviewResult | undefined) => void
}

/** 고른 도서의 지금 상태 배지 */
function statusBadge({ book, hidden }: ActionSubject): { text: string; tone: StatusTone } {
  if (hidden) return { text: FINAL_STATUS_LABEL[hidden.review.finalStatus], tone: 'neutral' }
  const status = book!.status
  const tone = ({ REVIEW_REQUIRED: 'review', MISPLACED: 'misplaced', NORMAL: 'normal', UNCONFIRMED: 'neutral' } as const)[
    status
  ]
  return { text: BOOK_STATUS_LABEL[status], tone }
}

/** 조치 대상 도서의 시트를 고른다: 사서 검토, 오배치 조치, 검토 결과를 확인하지 못한 상태. */
export default function ShelfActionSheet({
  sessionId,
  shelfId,
  shelfCode,
  subject,
  book,
  location,
  action,
  access,
  onClose,
  onDone,
  ...step
}: ShelfActionSheetProps) {
  const { form } = action
  const status = statusBadge(subject)
  const misplaced = book?.status === 'MISPLACED'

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
  if (form && misplaced) {
    return (
      <MisplacedSheet
        key={`${form.observation.observationId}:${form.formSession}:${form.generation}`}
        sessionId={sessionId}
        shelfCode={shelfCode}
        book={book}
        location={location}
        access={access}
        notice={action.notice}
        onClose={onClose}
        onEditReview={() => action.restart('review')}
        onCancelReview={() => action.restart('review', true)}
        onPendingChange={action.setPending}
        {...step}
      />
    )
  }
  const observation = (subject.book ?? subject.hidden)!.observation
  return (
    <ActionSheet status={status} notice={action.notice} onClose={onClose} {...step}>
      <VisionInfo sessionId={sessionId} shelfCode={shelfCode} observation={observation} />
      <p className="review-hint">검토 결과를 확인하지 못해 조치할 수 없습니다.</p>
      <ReviewAccessNotice state={access} />
    </ActionSheet>
  )
}
