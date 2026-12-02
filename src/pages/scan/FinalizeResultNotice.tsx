import { useMutationState } from '@tanstack/react-query'
import { scanKeys } from '@/hooks/scan/queryKeys'
import type { FinalizeResponse } from '@/types/scan/review'
import './scanReview.css'

/** 이 화면에서 방금 성공한 확정의 결과. 응답에만 있는 값이라 다시 조회하지 않는다. */
export default function FinalizeResultNotice({ sessionId }: { sessionId: number }) {
  const results = useMutationState({
    filters: { mutationKey: scanKeys.finalize(sessionId), exact: true, status: 'success' },
    select: (mutation) => mutation.state.data as FinalizeResponse,
  })
  const summary = results.at(-1)?.summary
  if (!summary) return null

  return (
    <div className="scan-finalized" role="status">
      <p>회차를 확정했습니다.</p>
      <dl>
        {[
          ['위치 반영 도서', summary.confirmedBooks],
          ['이동 완료 반영', summary.relocated],
          ['소재불명 후보', summary.missingCandidates],
        ].map(([label, count]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{count}권</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
