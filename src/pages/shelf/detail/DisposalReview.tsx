import { Link } from 'react-router-dom'
import { ChevronRightIcon, InfoIcon, MapPinIcon } from '@/components/common/icons'
import { useBookEvaluation, useDisposalDecisionOf } from '@/hooks/disposal/useDisposalReview'
import { useEvaluationSettings } from '@/hooks/evaluation/useEvaluationSettings'
import DisposalDecisionSection from '../actions/disposal/DisposalDecisionSection'
import { shelfPaths } from '../shelfPaths'
import { locationText, reasonSummary, scoreFactsText, scoreText, thresholdOf } from './disposalReviewView'
import './disposalReview.css'

// 서가 상세에서 고른 폐기 검토 후보 도서의 평가 점수와 사서 조치(폐기 대상 선정·유지).
// 시스템은 후보를 제안만 하고 폐기 여부는 사서가 정한다. 평가축별 세부 근거는 별도 화면이 맡는다.

interface DisposalReviewProps {
  sessionId: number
  /** 회차의 자료실. 현재 조치를 찾을 때 조치 목록을 좁힌다. */
  zone: string
  bookId: number
  /** 점검에서 관측한 자리. 이 서가에서 관측하지 않은 도서에는 없다. */
  shelfCode?: string
  detectedOrder?: number
  /** 이동 조치를 마친 도서. 이 서가의 위치는 점검에서 관측한 자리다. */
  relocated?: boolean
  copyNumber: string | null
}

export default function DisposalReview({ sessionId, zone, bookId, shelfCode, detectedOrder, copyNumber, relocated }: DisposalReviewProps) {
  const evaluation = useBookEvaluation(sessionId, bookId)
  const settings = useEvaluationSettings()
  const composite = evaluation.data?.composite
  const decision = useDisposalDecisionOf(composite?.evaluationId ?? Number.NaN, zone)
  const threshold = composite ? thresholdOf(composite, settings.data) : null

  return (
    <div className="disposal-review">
      {shelfCode !== undefined && detectedOrder !== undefined && (
        <p className="disposal-review-location">
          <MapPinIcon size={16} />
          <span>
            {relocated ? '관측 위치' : '위치'}: <strong>{locationText(shelfCode, detectedOrder)}</strong>
            {copyNumber && (
              <>
                {' '}
                · 복본 <strong>{copyNumber}</strong>
              </>
            )}
          </span>
        </p>
      )}

      {!composite ? (
        evaluation.isError ? (
          <div className="disposal-review-state" role="alert">
            <p>평가 정보를 불러오지 못했습니다.</p>
            <button type="button" onClick={() => void evaluation.refetch()} disabled={evaluation.isFetching}>
              다시 시도
            </button>
          </div>
        ) : (
          <p className="disposal-review-state" role="status">
            평가 정보를 불러오는 중…
          </p>
        )
      ) : (
        <>
          <section className="disposal-score" aria-label="폐기 점수">
            <div className="disposal-score-head">
              <h4>
                폐기 점수 <span className="disposal-score-tag">잠정 점수</span>
              </h4>
              {threshold !== null && <p>기준 {scoreText(threshold)}점 이상</p>}
            </div>
            <p className="disposal-score-value">
              {composite.finalScore === null ? (
                <strong>평가 불가</strong>
              ) : (
                <strong>
                  {scoreText(composite.finalScore)}
                  <small>점</small>
                </strong>
              )}
            </p>
            <div className="disposal-score-foot">
              <p>
                <InfoIcon size={16} />
                <span>{(evaluation.data && scoreFactsText(evaluation.data)) ?? reasonSummary(composite.reason) ?? '선정 근거 없음'}</span>
              </p>
              <Link to={shelfPaths.disposalEvidence(sessionId, bookId)}>
                세부 근거
                <ChevronRightIcon size={14} />
              </Link>
            </div>
          </section>

          {decision.data !== undefined ? (
            <>
              {decision.isError && (
                <div className="disposal-review-state" role="alert">
                  <p>조치 결과를 새로 불러오지 못했습니다.</p>
                  <button type="button" onClick={() => void decision.refetch()} disabled={decision.isFetching}>
                    다시 시도
                  </button>
                </div>
              )}
              <DisposalDecisionSection
                // 저장된 조치가 바뀌면(저장 성공, 다시 조회) 폼을 저장된 값으로 다시 시작한다.
                // 다시 조회가 실패해도 이전 값이 남아 있으면 폼을 유지해 작성 중인 내용을 잃지 않는다.
                key={`${composite.evaluationId}:${decision.data?.decidedAt ?? ''}`}
                sessionId={sessionId}
                evaluationId={composite.evaluationId}
                zone={zone}
                saved={decision.data}
              />
            </>
          ) : decision.isError ? (
            <div className="disposal-review-state" role="alert">
              <p>조치 결과를 불러오지 못했습니다.</p>
              <button type="button" onClick={() => void decision.refetch()} disabled={decision.isFetching}>
                다시 시도
              </button>
            </div>
          ) : (
            <p className="disposal-review-state" role="status">
              조치 결과를 불러오는 중…
            </p>
          )}
        </>
      )}
    </div>
  )
}
