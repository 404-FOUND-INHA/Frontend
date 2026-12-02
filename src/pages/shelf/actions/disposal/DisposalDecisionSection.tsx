import { useId, useState } from 'react'
import { useSaveDisposalDecision } from '@/hooks/disposal/useDisposalReview'
import { useAuthSessionKey } from '@/hooks/scan/authSession'
import { useEvaluationStatus } from '@/hooks/scan/useEvaluationStatus'
import { useScanPermission, type ScanPermission } from '@/hooks/scan/useScanPermission'
import { disposalGateOf } from '@/pages/scan/evaluationRunView'
import { DISPOSAL_MEMO_MAX_LENGTH, type DisposalDecision, type DisposalDecisionResponse } from '@/types/disposal/decision'
import {
  DECISION_BADGE,
  DECISION_NOTE,
  DECISION_OPTIONS,
  isDirty,
  saveErrorText,
} from '../../detail/disposalReviewView'
import { MemoField } from '../ActionSheet'
import RecordBox from '../RecordBox'
import '../actions.css'

// 폐기 검토 후보의 사서 조치(폐기 대상 선정·유지)와 기록. 시스템은 후보를 제안만 하고 사서가 정한다.

const PERMISSION_NOTE: Record<Exclude<ScanPermission, 'allowed'>, string> = {
  checking: '권한을 확인하는 중입니다.',
  denied: '조치 결과는 사서만 저장할 수 있습니다.',
  failed: '권한을 확인하지 못해 조치 결과를 저장할 수 없습니다.',
}

interface DisposalDecisionSectionProps {
  /** 조치하는 회차. 이 회차의 가치평가가 완료돼야 조치를 저장할 수 있다. */
  sessionId: number
  evaluationId: number
  /** 회차의 자료실. 저장 직전에 지금의 조치를 확인할 때 쓴다. */
  zone: string
  saved: DisposalDecisionResponse | null
}

export default function DisposalDecisionSection({ sessionId, evaluationId, zone, saved }: DisposalDecisionSectionProps) {
  const access = useScanPermission()
  const formSession = useAuthSessionKey()
  const save = useSaveDisposalDecision()
  // 가치평가가 끝나지 않은 회차는 조치를 저장하지 않는다. 평가 결과와 기존 조치 기록은 그대로 본다.
  const gate = disposalGateOf(useEvaluationStatus(sessionId))
  /** 이전의 조치 보류는 결정이 아니라서 다시 고르게 한다. */
  const decided = saved && saved.decision !== 'HOLD' ? saved : null
  const [editing, setEditing] = useState(false)
  const [choice, setChoice] = useState<DisposalDecision | null>(decided?.decision ?? null)
  const [memo, setMemo] = useState(saved?.memo ?? '')
  const name = useId()
  const editable = access.permission === 'allowed' && gate.allowed
  const disabled = !editable || save.isPending
  const dirty = isDirty(saved, { decision: choice, memo })

  const submit = () => {
    if (!choice || !dirty || save.isPending) return
    save.mutate(
      { evaluationId, request: { decision: choice, memo: memo.trim() || null }, formSession, base: saved, zone, sessionId },
      { onSuccess: () => setEditing(false) },
    )
  }

  if (decided && !editing) {
    const decision = decided.decision as 'DISPOSE' | 'KEEP'
    return (
      <div className="disposal-action">
        <RecordBox
          // 실제 제적과 구분되도록 기록에는 고른 조치의 이름을 쓴다.
          result={decision === 'DISPOSE' ? '폐기 대상 선정' : DECISION_BADGE.KEEP}
          actorId={decided.decidedBy}
          at={decided.decidedAt}
          memo={decided.memo}
          note={DECISION_NOTE[decision]}
        />
        {!gate.allowed && <p className="review-hint">{gate.text}</p>}
        {editable && (
          <div className="action-buttons">
            <button type="button" className="scan-dialog-btn review-btn--outline" onClick={() => setEditing(true)}>
              조치 수정
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <form
      className="disposal-action"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      {saved && !decided && (
        <RecordBox
          title="이전 조치 기록"
          result={DECISION_BADGE[saved.decision]}
          actorId={saved.decidedBy}
          at={saved.decidedAt}
          memo={saved.memo}
          note="폐기 대상 선정 또는 유지를 선택해 주세요."
        />
      )}
      <fieldset className="action-choices" disabled={disabled}>
        <legend>조치 결과</legend>
        {DECISION_OPTIONS.map((option) => (
          <label key={option.value}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={choice === option.value}
              onChange={() => setChoice(option.value)}
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      <MemoField value={memo} maxLength={DISPOSAL_MEMO_MAX_LENGTH} disabled={disabled} onChange={setMemo} />
      {choice && choice !== 'HOLD' && <p className="review-hint">{DECISION_NOTE[choice]}</p>}
      {!gate.allowed && <p className="review-hint" role="status">{gate.text}</p>}
      {gate.allowed && access.permission !== 'allowed' && (
        <p className="review-hint">{PERMISSION_NOTE[access.permission]}</p>
      )}
      {save.isError && (
        <p className="review-error" role="alert">
          {saveErrorText(save.error)}
        </p>
      )}
      {editable && (
        <div className="action-buttons">
          {decided && (
            <button
              type="button"
              className="scan-dialog-btn scan-dialog-btn--cancel"
              disabled={save.isPending}
              onClick={() => {
                save.reset()
                setChoice(decided.decision)
                setMemo(decided.memo ?? '')
                setEditing(false)
              }}
            >
              돌아가기
            </button>
          )}
          <button type="submit" className="scan-dialog-btn scan-dialog-btn--confirm action-save" disabled={!dirty || save.isPending}>
            {save.isPending ? '저장 중…' : '조치 완료'}
          </button>
        </div>
      )}
    </form>
  )
}
