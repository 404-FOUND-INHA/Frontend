import { ApiError, ERROR_CODE } from '@/api/ApiError'
import type { EvaluationPreviewRequest, EvaluationPreviewResponse, PreviewCounts } from '@/types/evaluation/preview'
import { CRITERION_TYPES, type CriterionWeight } from '@/types/evaluation/settings'
import { getPreviewScores, type PreviewBookScores } from './previewScores'
import { validateUpdateRequest } from './settingsStore'

// 기준 변경 예상 영향의 Mock. Backend EvaluationPreviewService와 같이 같은 평가축 점수로 현재 기준과 요청 기준을 각각 계산한다.
// 계산 규칙은 CompositeScoreCalculator와 같다: 종합 점수 = Σ(점수 × 가중치)를 소수 둘째 자리에서 반올림(HALF_UP)하고
// 기준 점수 이상이면 후보, 가중치가 0보다 큰 평가축의 점수가 없으면 평가 불가.
// 부동소수 오차가 없도록 (점수 × 100) × 가중치(만분율)를 정수로 계산한다. 점수는 소수 둘째 자리까지라고 가정한다.

const WEIGHT_SCALE = 10_000

export function countByStatus(
  books: readonly PreviewBookScores[],
  weights: readonly CriterionWeight[],
  disposalThreshold: number,
): PreviewCounts {
  const bp = Object.fromEntries(CRITERION_TYPES.map((type) => [type, 0])) as Record<(typeof CRITERION_TYPES)[number], number>
  for (const w of weights) bp[w.criterion] = Math.round(w.weight * WEIGHT_SCALE)
  const thresholdHundredths = Math.round(disposalThreshold * 100)

  const counts: PreviewCounts = { disposalReview: 0, keep: 0, notEvaluable: 0 }
  for (const { scores } of books) {
    let sum = 0 // 종합 점수 × 1000000
    let evaluable = true
    for (const type of CRITERION_TYPES) {
      const score = scores[type]
      if (score === null) {
        if (bp[type] > 0) evaluable = false
        continue
      }
      sum += Math.round(score * 100) * bp[type]
    }
    if (!evaluable) counts.notEvaluable++
    else if (Math.floor((sum + WEIGHT_SCALE / 2) / WEIGHT_SCALE) >= thresholdHundredths) counts.disposalReview++
    else counts.keep++
  }
  return counts
}

/** active는 현재 활성 설정(가중치·기준 점수). sessionId를 주면 fixture 회차만 계산할 수 있고 다른 회차는 404다. */
export function buildPreview(
  request: EvaluationPreviewRequest,
  active: { disposalThreshold: number; weights: CriterionWeight[] },
): EvaluationPreviewResponse {
  validateUpdateRequest(request)
  const fixture = getPreviewScores()
  if (request.sessionId !== undefined && request.sessionId !== fixture.sessionId) {
    throw new ApiError(404, { code: ERROR_CODE.SCAN_SESSION_NOT_FOUND, message: '장서점검 회차를 찾을 수 없습니다.', errors: [] })
  }
  return {
    sessionId: fixture.sessionId,
    sessionName: fixture.sessionName,
    zone: fixture.zone,
    evaluatedBooks: fixture.books.length,
    current: countByStatus(fixture.books, active.weights, active.disposalThreshold),
    preview: countByStatus(fixture.books, request.weights, request.disposalThreshold),
  }
}
