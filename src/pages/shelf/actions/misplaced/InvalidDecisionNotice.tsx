import { reviewDateText } from '../../review/reviewView'
import type { MisplacementDecision } from '@/types/scan/misplacement'
import { INVALID_REASON_TEXT, MISPLACEMENT_ACTION_LABEL } from './misplacedText'

/** 지금은 유효하지 않은 이전 조치 기록. 이 기록만으로는 오배치를 정상으로 보지 않는다. */
export default function InvalidDecisionNotice({ decision }: { decision: MisplacementDecision }) {
  const { decidedByName, decidedAt, invalidReason, memo } = decision
  return (
    <div className="review-hint" role="status">
      <p>
        이전 조치({MISPLACEMENT_ACTION_LABEL[decision.decision]} · {decidedByName ?? '조치자 확인 불가'} ·{' '}
        {reviewDateText(decidedAt)}
        {memo ? ` · ${memo}` : ''})는 유효하지 않습니다.
        {invalidReason ? ` ${INVALID_REASON_TEXT[invalidReason]}` : ''}
      </p>
    </div>
  )
}
