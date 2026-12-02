import { useActionSummary } from '@/hooks/scan/useActionSummary'
import type { ScanSessionResponse } from '@/types/scan/api'
import type { ActionSummary } from '@/types/scan/review'
import ScanFinalizeActions from './ScanFinalizeActions'
import ScanLayoutButton from './ScanLayoutButton'
import { getActionViewState, progressPercent, remainingActions, retryActionSummary } from './scanReviewView'
import './scanDetail.css'
import './scanReview.css'

/**
 * 1차 사서 조치 현황과, 검토 중 회차의 서가 배치도 이동·회차 확정. 조회의 로딩과 오류는 이 영역 안에서만 표시한다.
 * 마운트하면 조회가 시작되므로, 분석이 끝난 회차에서만 렌더링한다. (showsReview)
 */
export default function ScanReviewSection({ session }: { session: ScanSessionResponse }) {
  const query = useActionSummary(session.id)
  const view = getActionViewState({
    isPending: query.isPending,
    isError: query.isError,
    isFetching: query.isFetching,
    error: query.error,
    data: query.data,
  })

  const retryButton = (
    <button
      type="button"
      className="scan-detail-btn"
      disabled={view.busy}
      onClick={() => retryActionSummary(session.id, query.refetch)}
    >
      {view.busy ? '불러오는 중…' : '다시 시도'}
    </button>
  )

  return (
    <section className="scan-review" aria-label="1차 조치 현황">
      {view.body === 'result' && view.refreshError && (
        <div className="scan-detail-notice" role="alert">
          <span>조치 현황을 새로 불러오지 못했습니다.</span>
          {retryButton}
        </div>
      )}

      <div className="scan-review-card">
        <div className="scan-review-head">
          <p className="scan-review-title">1차 조치 현황</p>
          {view.body === 'result' && session.status === 'REVIEW' && (
            <p className="scan-review-fraction">{view.summary.finalizable ? '확정 가능' : '확정 불가'}</p>
          )}
        </div>

        {view.body === 'loading' && (
          <p className="scan-review-state" role="status">
            조치 현황을 불러오는 중…
          </p>
        )}

        {view.body === 'error' && (
          <div className="scan-review-state" role="alert">
            <p>조치 현황을 불러오지 못했습니다.</p>
            {retryButton}
          </div>
        )}

        {view.body === 'result' && <ActionProgress summary={view.summary} />}
      </div>

      {/* 확정한 회차의 배치도 버튼은 결과 카드 아래에 둔다. (ScanDetailPage) */}
      {session.status === 'REVIEW' && (
        <>
          <ScanLayoutButton sessionId={session.id} />
          <ScanFinalizeActions session={session} actions={view} />
        </>
      )}
    </section>
  )
}

function ActionProgress({ summary }: { summary: ActionSummary }) {
  const { review, misplaced } = summary
  const rows = [
    { label: '검토 필요 도서 식별', done: review.reviewed, total: review.total },
    { label: '오배치 도서 이동', done: misplaced.relocated, total: misplaced.total },
  ]
  return (
    <>
      {rows.map(({ label, done, total }) => (
        <div key={label} className="scan-review-item">
          <p>
            <span>{label}</span>
            <strong>{total === 0 ? '대상 없음' : `${done} / ${total}권`}</strong>
          </p>
          {total > 0 && (
            <div
              className="scan-review-bar"
              role="progressbar"
              aria-label={label}
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={done}
              aria-valuetext={`${total}권 중 ${done}권 완료`}
            >
              <span style={{ width: `${progressPercent(done, total)}%` }} />
            </div>
          )}
        </div>
      ))}
      <div className="scan-review-counts">
        <span className="scan-review-done">미처리 {remainingActions(summary)}권</span>
        {review.remaining > 0 && <span>식별 결과에 따라 오배치가 늘 수 있습니다.</span>}
      </div>
    </>
  )
}
