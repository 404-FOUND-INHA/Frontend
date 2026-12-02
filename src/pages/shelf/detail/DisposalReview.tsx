import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRightIcon, InfoIcon, MapPinIcon } from '@/components/common/icons'
import { useBookEvaluation, useDisposalDecisionOf, useSaveDisposalDecision } from '@/hooks/disposal/useDisposalReview'
import { useEvaluationSettings } from '@/hooks/evaluation/useEvaluationSettings'
import { useScanPermission, type ScanPermission } from '@/hooks/scan/useScanPermission'
import { toDisplayDate } from '@/pages/scan/scanListView'
import { DISPOSAL_MEMO_MAX_LENGTH, type DisposalDecision, type DisposalDecisionResponse } from '@/types/disposal/decision'
import {
  DECISION_OPTIONS,
  decisionBadge,
  isDirty,
  locationText,
  reasonSummary,
  saveErrorText,
  scoreFactsText,
  scoreText,
  thresholdOf,
} from './disposalReviewView'
import { shelfPaths } from '../shelfPaths'
import './disposalReview.css'

// 서가 상세에서 고른 폐기 검토 후보 도서의 평가 점수와 사서 조치(폐기 대상 선정·유지·조치 보류).
// 시스템은 후보를 제안만 하고 폐기 여부는 사서가 정한다. 평가축별 세부 근거는 별도 화면이 맡는다.

interface DisposalReviewProps {
  sessionId: number
  /** 회차의 자료실. 현재 조치를 찾을 때 조치 목록을 좁힌다. */
  zone: string
  bookId: number
  shelfCode: string
  detectedOrder: number
  copyNumber: string | null
}

const PERMISSION_NOTE: Record<Exclude<ScanPermission, 'allowed'>, string> = {
  checking: '권한을 확인하는 중입니다.',
  denied: '조치 결과는 사서만 저장할 수 있습니다.',
  failed: '권한을 확인하지 못해 조치 결과를 저장할 수 없습니다.',
}

export default function DisposalReview({ sessionId, zone, bookId, shelfCode, detectedOrder, copyNumber }: DisposalReviewProps) {
  const evaluation = useBookEvaluation(sessionId, bookId)
  const settings = useEvaluationSettings()
  const composite = evaluation.data?.composite
  const decision = useDisposalDecisionOf(composite?.evaluationId ?? Number.NaN, zone)
  const threshold = composite ? thresholdOf(composite, settings.data) : null

  return (
    <div className="disposal-review">
      <p className="disposal-review-location">
        <MapPinIcon size={16} />
        <span>
          위치: <strong>{locationText(shelfCode, detectedOrder)}</strong>
          {copyNumber && (
            <>
              {' '}
              · 복본 <strong>{copyNumber}</strong>
            </>
          )}
        </span>
      </p>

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
              <DecisionForm
                // 저장된 조치가 바뀌면(저장 성공, 다시 조회) 폼을 저장된 값으로 다시 시작한다.
                // 다시 조회가 실패해도 이전 값이 남아 있으면 폼을 유지해 작성 중인 내용을 잃지 않는다.
                key={`${composite.evaluationId}:${decision.data?.decidedAt ?? ''}`}
                evaluationId={composite.evaluationId}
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

function DecisionForm({ evaluationId, saved }: { evaluationId: number; saved: DisposalDecisionResponse | null }) {
  const access = useScanPermission()
  const save = useSaveDisposalDecision()
  const [choice, setChoice] = useState<DisposalDecision | null>(saved?.decision ?? null)
  const [memo, setMemo] = useState(saved?.memo ?? '')
  const name = useId()
  const memoId = useId()
  const editable = access.permission === 'allowed'
  const disabled = !editable || save.isPending
  const dirty = isDirty(saved, { decision: choice, memo })

  const submit = () => {
    if (!choice || !dirty || save.isPending) return
    save.mutate({ evaluationId, request: { decision: choice, memo: memo.trim() || null } })
  }

  return (
    <form
      className="disposal-decision"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <fieldset className="disposal-decision-box" disabled={disabled}>
        <legend className="disposal-decision-head">
          <span>조치 결과 (사서 권한)</span>
          <span className={saved ? `disposal-decision-badge disposal-decision-badge--${saved.decision}` : 'disposal-decision-badge'}>
            {decisionBadge(saved)}
          </span>
        </legend>
        {DECISION_OPTIONS.map((option) => (
          <label key={option.value} className="disposal-decision-option">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={choice === option.value}
              onChange={() => setChoice(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>

      <label className="disposal-memo-label" htmlFor={memoId}>
        검토 메모 (선택)
      </label>
      <textarea
        id={memoId}
        className="disposal-memo"
        rows={2}
        maxLength={DISPOSAL_MEMO_MAX_LENGTH}
        placeholder="특이사항이나 의견을 입력하세요."
        value={memo}
        disabled={disabled}
        onChange={(event) => setMemo(event.target.value)}
      />

      {access.permission !== 'allowed' && (
        <p className="disposal-decision-note">{PERMISSION_NOTE[access.permission]}</p>
      )}
      {saved && (
        <p className="disposal-decision-note">마지막 조치: {toDisplayDate(saved.decidedAt) ?? saved.decidedAt}</p>
      )}
      {save.isError && (
        <p className="disposal-decision-error" role="alert">
          {saveErrorText(save.error)}
        </p>
      )}

      {editable && (
        <button type="submit" className="disposal-decision-submit" disabled={!dirty || save.isPending}>
          {save.isPending ? '저장하는 중…' : '조치 결과 저장'}
        </button>
      )}
    </form>
  )
}
