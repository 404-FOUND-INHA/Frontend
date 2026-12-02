import { useState } from 'react'
import { isApiError } from '@/api/ApiError'
import { useDisposalCandidates } from '@/hooks/scan/useDisposalCandidates'
import { useEvaluationStatus } from '@/hooks/scan/useEvaluationStatus'
import { useRetryEvaluation } from '@/hooks/scan/useRetryEvaluation'
import { useScanPermission } from '@/hooks/scan/useScanPermission'
import { reviewDateText } from '@/pages/shelf/review/reviewView'
import { type EvaluationStatusResponse } from '@/types/scan/evaluationRun'
import { evaluationErrorText, progressOf, retryErrorText } from './evaluationRunView'
import './evaluationRun.css'
import './scanDetail.css'

const BADGE = {
  PENDING: { text: '준비 중', tone: 'progress' },
  RUNNING: { text: '진행 중', tone: 'progress' },
  COMPLETED: { text: '완료', tone: 'success' },
  PARTIALLY_FAILED: { text: '일부 실패', tone: 'attention' },
  FAILED: { text: '실패', tone: 'failed' },
  NOT_STARTED: { text: '이전 방식', tone: 'neutral' },
} as const

/**
 * 확정한 회차의 가치평가 진행 상태. 평가는 확정 뒤 서버가 자동으로 실행하고 이 카드는 상태를 보여 준다.
 * 회차 확정과 가치평가의 성패는 별개라, 평가가 실패해도 점검 회차가 실패한 것처럼 보이지 않는다.
 */
export default function EvaluationRunSection({ sessionId }: { sessionId: number }) {
  const run = useEvaluationStatus(sessionId)
  const results = useDisposalCandidates(sessionId)
  const permission = useScanPermission()
  const retry = useRetryEvaluation(sessionId)
  const status = run.data
  // 실행 이력이 없는 회차: 기존 평가 결과가 있으면 미평가로 보지 않는다.
  const hasResults = results.data !== undefined && results.data.summary.total > 0
  const refreshFailed = run.isError && status !== undefined

  let body: React.ReactNode
  if (!status) {
    body = run.isError ? (
      <LoadError onRetry={() => void run.refetch({ cancelRefetch: false })} busy={run.isFetching} />
    ) : (
      <p className="eval-text" role="status">
        가치평가 상태를 확인하는 중…
      </p>
    )
  } else {
    body = (
      <>
        {refreshFailed && <LoadError refresh onRetry={() => void run.refetch({ cancelRefetch: false })} busy={run.isFetching} />}
        <RunBody status={status} hasResults={hasResults} resultsKnown={results.data !== undefined} />
        <RetryArea
          status={status}
          hasResults={hasResults}
          resultsKnown={results.data !== undefined}
          canRetry={permission.permission === 'allowed'}
          pending={retry.isPending}
          error={retry.isError ? retry.error : null}
          onRetry={retry.run}
        />
      </>
    )
  }
  // 실행 이력이 없고 평가 결과도 확인되지 않은 회차는 알릴 것이 없다.
  if (status?.status === 'NOT_STARTED' && !hasResults && !(permission.permission === 'allowed' && results.data)) return null

  const badge = status ? BADGE[status.status] : null
  return (
    <section className="eval-run" aria-label="가치평가 진행 상태">
      <div className="eval-run-card">
        <div className="eval-run-head">
          <h3>가치평가</h3>
          {badge && <span className={`eval-badge eval-badge--${badge.tone}`}>{badge.text}</span>}
        </div>
        {body}
      </div>
    </section>
  )
}

function LoadError({ onRetry, busy, refresh = false }: { onRetry: () => void; busy: boolean; refresh?: boolean }) {
  return (
    <div className="scan-detail-notice" role="alert">
      <span>{refresh ? '가치평가 상태를 새로 불러오지 못했습니다. 마지막으로 받은 상태입니다.' : '가치평가 상태를 불러오지 못했습니다.'}</span>
      <button type="button" className="scan-detail-btn" disabled={busy} onClick={onRetry}>
        {busy ? '불러오는 중…' : '다시 시도'}
      </button>
    </div>
  )
}

function Spinner() {
  return <span className="eval-spinner" aria-hidden="true" />
}

function Stats({ items }: { items: [string, number][] }) {
  return (
    <dl className="eval-stats">
      {items.map(([label, count]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{count}권</dd>
        </div>
      ))}
    </dl>
  )
}

function RunBody({
  status,
  hasResults,
  resultsKnown,
}: {
  status: EvaluationStatusResponse
  hasResults: boolean
  resultsKnown: boolean
}) {
  switch (status.status) {
    case 'NOT_STARTED':
      return hasResults ? (
        <p className="eval-text">자동 가치평가를 도입하기 전에 평가를 마친 회차입니다. 평가 결과는 아래에서 볼 수 있습니다.</p>
      ) : resultsKnown ? (
        <p className="eval-text">이 회차는 아직 가치평가를 하지 않았습니다.</p>
      ) : null
    case 'PENDING':
      return (
        <>
          <p className="eval-title">
            <Spinner />
            가치평가를 준비하고 있습니다
          </p>
          <p className="eval-text">이 화면을 나가도 가치평가는 계속 진행됩니다. 소재불명 조치도 지금 할 수 있습니다.</p>
        </>
      )
    case 'RUNNING':
      return status.stage === 'COMPOSITE' ? <Composite status={status} /> : <JevProgress status={status} />
    case 'COMPLETED':
      return (
        <>
          <p className="eval-title eval-title--success">가치평가가 완료되었습니다</p>
          {status.totalBooks === 0 && <p className="eval-text">평가할 도서가 없어 바로 완료되었습니다.</p>}
          <Stats
            items={[
              ['평가 처리', status.evaluatedBooks],
              ['폐기 검토 후보', status.disposalCandidates],
              ['판정 불가', status.notEvaluable],
            ]}
          />
          {status.completedAt && <p className="eval-meta">완료 {reviewDateText(status.completedAt)}</p>}
        </>
      )
    case 'PARTIALLY_FAILED':
      return (
        <>
          <p className="eval-title eval-title--attention">일부 도서의 평가에 실패했습니다</p>
          <p className="eval-text">
            성공한 도서로 종합 평가를 마쳤습니다. 평가하지 못한 도서는 판정 불가로 처리했으며, 다시 시도하면 실패한 도서만 평가합니다.
          </p>
          <Stats
            items={[
              ['평가 성공', status.jevSucceeded],
              ['평가 실패', status.jevFailed],
              ['폐기 검토 후보', status.disposalCandidates],
              ['판정 불가', status.notEvaluable],
            ]}
          />
          <Failures failures={status.failures} />
          {status.completedAt && <p className="eval-meta">종료 {reviewDateText(status.completedAt)}</p>}
        </>
      )
    case 'FAILED':
      return (
        <>
          <p className="eval-title eval-title--failed">가치평가에 실패했습니다</p>
          <p className="eval-text">{evaluationErrorText(status.errorMessage)}</p>
          <p className="eval-text">장서점검 회차는 정상적으로 확정되었고, 소재불명 후보는 그대로 조치할 수 있습니다.</p>
          {status.totalBooks > 0 && (
            <Stats
              items={[
                ['처리', status.processedBooks],
                ['평가 성공', status.jevSucceeded],
                ['평가 실패', status.jevFailed],
              ]}
            />
          )}
          <Failures failures={status.failures} />
          {status.completedAt && <p className="eval-meta">종료 {reviewDateText(status.completedAt)}</p>}
        </>
      )
  }
}

function JevProgress({ status }: { status: EvaluationStatusResponse }) {
  const { ratio, percent } = progressOf(status)
  return (
    <>
      <p className="eval-title">
        <Spinner />
        JEV 평가 진행 중
      </p>
      {ratio === null ? (
        <p className="eval-text">평가 대상 도서를 확인하는 중입니다.</p>
      ) : (
        <>
          <div className="eval-progress-line">
            <span>
              처리 {status.processedBooks} / {status.totalBooks}권
            </span>
            <strong>{percent}%</strong>
          </div>
          <div
            className="eval-bar"
            role="progressbar"
            aria-label="JEV 평가 처리율"
            aria-valuemin={0}
            aria-valuemax={status.totalBooks}
            aria-valuenow={status.processedBooks}
            aria-valuetext={`${status.totalBooks}권 중 ${status.processedBooks}권 처리, ${percent}%`}
          >
            <span style={{ width: `${(ratio * 100).toFixed(2)}%` }} />
          </div>
          <Stats
            items={[
              ['평가 성공', status.jevSucceeded],
              ['평가 실패', status.jevFailed],
            ]}
          />
        </>
      )}
      <p className="eval-text">이 화면을 나가도 가치평가는 계속 진행됩니다.</p>
    </>
  )
}

function Composite({ status }: { status: EvaluationStatusResponse }) {
  return (
    <>
      <p className="eval-step-done">
        JEV 평가 완료 · {status.processedBooks} / {status.totalBooks}권 처리
      </p>
      <p className="eval-title">
        <Spinner />
        종합 가치평가 진행 중
      </p>
      <p className="eval-text">평가 결과를 종합해 폐기 검토 후보를 가리고 있습니다. 이 화면을 나가도 계속 진행됩니다.</p>
    </>
  )
}

function Failures({ failures }: { failures: EvaluationStatusResponse['failures'] }) {
  const [open, setOpen] = useState(false)
  if (failures.length === 0) return null
  return (
    <div className="eval-failures">
      <button type="button" className="scan-detail-btn scan-detail-btn--ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? '실패 도서 접기' : `실패 도서 ${failures.length}권 보기`}
      </button>
      {open && (
        <ul>
          {failures.map(({ bookId, reason }) => (
            <li key={bookId}>
              <strong>도서 ID {bookId}</strong>
              <span>{evaluationErrorText(reason)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function RetryArea({
  status,
  hasResults,
  resultsKnown,
  canRetry,
  pending,
  error,
  onRetry,
}: {
  status: EvaluationStatusResponse
  hasResults: boolean
  resultsKnown: boolean
  canRetry: boolean
  pending: boolean
  error: unknown
  onRetry: () => boolean
}) {
  // 실패·일부 실패는 재시도, 실행 이력이 없고 평가 결과도 없는 확정 회차는 처음 평가한다.
  const firstRun = status.status === 'NOT_STARTED' && resultsKnown && !hasResults
  const retryable = (status.status === 'FAILED' || status.status === 'PARTIALLY_FAILED') && status.retryable
  if (!firstRun && !retryable) return null
  const label = firstRun ? '가치평가 실행' : '가치평가 다시 시도'
  return (
    <div className="eval-retry">
      {canRetry ? (
        <button type="button" className="scan-detail-btn" disabled={pending} onClick={onRetry}>
          {pending ? '요청 중…' : label}
        </button>
      ) : (
        <p className="eval-text">{firstRun ? '가치평가 실행은' : '재시도는'} 사서만 할 수 있습니다.</p>
      )}
      {error !== null && !pending && (
        <p className="eval-error" role="alert">
          {retryErrorText(error)}
          {isApiError(error) && error.status === 409 ? ' (상태를 다시 확인합니다)' : ''}
        </p>
      )}
    </div>
  )
}
