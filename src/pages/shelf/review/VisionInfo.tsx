import { useObservationDetail } from '@/hooks/scan/useObservationDetail'
import { STATUS_REASON_LABEL } from '@/pages/scan/scanAnalysisView'
import type { ObservationItem } from '@/types/scan/analysis'
import { ActionRows } from '../actions/ActionSheet'
import { recognizedFields } from '../detail/shelfDetailText'

/** 관측의 Vision 인식 정보. API가 주는 값만 보여 준다(단·좌우 위치 같은 값은 없다). */
export default function VisionInfo({
  sessionId,
  shelfCode,
  observation,
}: {
  sessionId: number
  shelfCode: string
  observation: ObservationItem
}) {
  const duplicates = useObservationDetail(sessionId, observation.observationId).data?.duplicateObservations ?? []
  const recognized = recognizedFields(observation)
  const matched = observation.matchedBook
  return (
    <section className="action-box" aria-label="Vision 인식 정보">
      <div className="action-box-head">
        <h4>Vision 인식 정보</h4>
        {observation.statusReason && <p>{STATUS_REASON_LABEL[observation.statusReason]}</p>}
      </div>
      <ActionRows
        rows={[
          { label: '발견 서가', value: `${shelfCode} 서가 · 관측 순서 ${observation.detectedOrder}번째` },
          ...(recognized.length > 0
            ? recognized.map(({ label, value }) => ({ label, value, highlight: label === '인식 라벨' }))
            : matched ? [] : [{ label: '인식 결과', value: '인식 정보 없음' }]),
          { label: '자동 매칭', value: matched ? `${matched.title} (${matched.callNumber})` : '없음' },
          ...(duplicates.length > 0
            ? [
                {
                  label: '중복 관측',
                  value: duplicates
                    .map((item) => `${item.detectedShelfCode ?? '서가 확인 불가'} 서가 ${item.detectedOrder}번째`)
                    .join(', '),
                },
              ]
            : []),
        ]}
      />
    </section>
  )
}
