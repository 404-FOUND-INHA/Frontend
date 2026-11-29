import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query'
import { previewEvaluationSettings } from '@/api/evaluationSettings'
import type { EvaluationPreviewRequest } from '@/types/evaluation/preview'
import { evaluationKeys } from './queryKeys'

export const evaluationPreviewQueryOptions = (request: EvaluationPreviewRequest) =>
  queryOptions({
    queryKey: evaluationKeys.preview(request),
    queryFn: ({ queryKey: [, , body] }) => previewEvaluationSettings(body),
  })

/**
 * 저장하지 않은 기준의 예상 영향. request가 null이면(가중치 합계 오류 등) 요청하지 않는다.
 * 기준을 바꾸는 동안 이전 결과를 보여 주어 숫자가 깜빡이지 않게 한다.
 */
export function useEvaluationPreview(request: EvaluationPreviewRequest | null) {
  return useQuery({
    ...evaluationPreviewQueryOptions(request ?? { disposalThreshold: 0, weights: [] }),
    enabled: request !== null,
    placeholderData: keepPreviousData,
  })
}
