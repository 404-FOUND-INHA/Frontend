import type { ReactNode } from 'react'
import { useActorName } from '@/hooks/useActorName'
import { reviewDateText } from '../review/reviewView'
import { ActionRows } from './ActionSheet'
import './actions.css'

interface RecordBoxProps {
  title?: string
  /** 조치 결과 */
  result: string
  actorId: number | null
  /** 조치자 이름. 응답이 주지 않으면(null·생략) 사용자 ID로 찾아 쓴다. */
  actorName?: string | null
  at: string | null
  memo: string | null
  /** 이 조치가 바꾸는 것과 바꾸지 않는 것 */
  note?: ReactNode
}

/** 소재불명·폐기 조치의 기록. 오배치의 조치 기록(ResolvedSection)과 같은 모양이다. */
export default function RecordBox({ title = '조치 기록', result, actorId, actorName, at, memo, note }: RecordBoxProps) {
  const looked = useActorName(actorName ? null : actorId)
  const actor = actorName ?? looked
  return (
    <section className="action-box" aria-label={title}>
      <div className="action-box-head">
        <h4>{title}</h4>
      </div>
      <ActionRows
        rows={[
          { label: '조치 결과', value: result },
          { label: '조치자', value: actor },
          { label: '조치 일시', value: at ? reviewDateText(at) : '확인 불가' },
          { label: '조치 메모', value: memo ?? '없음' },
        ]}
      />
      {note && <p className="review-hint">{note}</p>}
    </section>
  )
}
