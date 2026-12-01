import ScanPermissionNotice from '@/pages/scan/ScanPermissionNotice'
import type { ReviewResult } from '@/types/scan/review'
import { REVIEW_ACCESS_TEXT, reviewFields } from './reviewView'
import type { ReviewAccessState } from './useReviewAccess'
import './review.css'

/** 사서 검토 기록 */
export function ReviewRecord({ review }: { review: ReviewResult }) {
  return (
    <dl className="review-record" aria-label="검토 기록">
      {reviewFields(review).map((field) => (
        <div key={field.label}>
          <dt>{field.label}</dt>
          <dd>{field.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** 지금 조치할 수 없는 까닭. 확인에 실패했으면 다시 확인할 수 있다. */
export function ReviewAccessNotice({ state: { access, busy, retry } }: { state: ReviewAccessState }) {
  const text = REVIEW_ACCESS_TEXT[access]
  if (text === null) return null
  if (access === 'permissionFailed' || access === 'stale') {
    return <ScanPermissionNotice busy={busy} onRetry={retry} message={text} />
  }
  return (
    <p className="review-hint" role="status">
      {text}
    </p>
  )
}
