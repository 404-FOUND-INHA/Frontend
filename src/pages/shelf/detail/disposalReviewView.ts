import { ERROR_CODE, isApiError } from '@/api/ApiError'
import { DISPOSAL_STALE_CODE } from '@/hooks/disposal/useDisposalReview'
import { describeBlocked } from '@/hooks/scan/mutationGuard'
import type { DisposalDecision, DisposalDecisionResponse } from '@/types/disposal/decision'
import type { EvaluationComposite, EvaluationDetailResponse } from '@/types/evaluation/detail'
import type { EvaluationSettingsResponse } from '@/types/evaluation/settings'

// 서가 상세의 폐기 검토 후보 조치 표시 문구(순수 함수).

/** 사서가 고를 수 있는 조치. 조치 보류는 이전 기록을 보여 줄 때만 쓴다. */
export const DECISION_OPTIONS: readonly { value: DisposalDecision; label: string }[] = [
  { value: 'DISPOSE', label: '폐기 대상으로 선정' },
  { value: 'KEEP', label: '유지 (폐기 대상 제외)' },
]

/** 조치가 바꾸는 것과 바꾸지 않는 것 */
export const DECISION_NOTE: Record<'DISPOSE' | 'KEEP', string> = {
  DISPOSE: '폐기 대상으로 선정한 것이며 도서를 제적하지는 않습니다.',
  KEEP: '유지하기로 해 폐기 검토 표시를 해제합니다.',
}

/** 카드 위의 조치 상태 배지 */
export const DECISION_BADGE: Record<DisposalDecision, string> = {
  DISPOSE: '폐기 확정',
  KEEP: '유지',
  HOLD: '조치 보류',
}

export function decisionBadge(decision: DisposalDecisionResponse | null | undefined): string {
  return decision ? DECISION_BADGE[decision.decision] : '검토 전'
}

/** 점수 표기: 정수면 그대로, 아니면 소수 첫째 자리까지 */
export function scoreText(score: number): string {
  return Number.isInteger(score) ? String(score) : (Math.round(score * 10) / 10).toFixed(1)
}

/**
 * 이 평가를 계산한 기준 점수. Backend가 평가에 쓴 값(composite.threshold)을 주면 그것을 쓴다. 없으면(점수를 계산하지 않았거나
 * 값을 읽지 못함) 지금 설정이 평가에 쓴 설정과 같을 때만 안다(기준을 바꾼 뒤의 평가와 섞지 않는다).
 * Backend는 저장된 설정이 없으면 "default" 버전으로 계산한다.
 */
export function thresholdOf(composite: EvaluationComposite, settings: EvaluationSettingsResponse | undefined): number | null {
  if (composite.threshold !== null) return composite.threshold
  if (!settings) return null
  const version = settings.profileVersion ?? 'default'
  return version === composite.profileVersion ? settings.disposalThreshold : null
}

const TOP_CONTRIBUTION = '기여도가 가장 큰 평가축:'

/**
 * 카드에 한 줄로 보여 줄 선정 근거. 기여도가 가장 큰 평가축이 있으면 그 줄을, 없으면 첫 줄을 쓴다.
 * 전체 근거는 세부 근거 화면에서 본다.
 */
export function reasonSummary(reason: string | null): string | null {
  const lines = reason?.split('\n').map((line) => line.trim()).filter(Boolean) ?? []
  const top = lines.find((line) => line.startsWith(TOP_CONTRIBUTION))
  if (top && !top.includes('물리적 상태')) return `가장 큰 영향: ${top.slice(TOP_CONTRIBUTION.length).trim()}`
  return lines[0] ?? null
}

/**
 * 점수 카드 아래 한 줄: 최근 대출, 복본 수, 발행 연도. 알 수 없는 항목은 빼고, 하나도 없으면 null이다.
 * 도서 정보를 읽을 수 없어 facts가 없으면 선정 근거 요약(reasonSummary)을 대신 쓴다.
 */
export function scoreFactsText(detail: {
  facts: EvaluationDetailResponse['facts']
  book: Pick<EvaluationDetailResponse['book'], 'publishedYear'>
}): string | null {
  const { facts, book } = detail
  const parts = [
    facts ? `최근 ${facts.recentLoanYears}년 대출 ${facts.recentLoanCount}회` : null,
    facts ? `복본 ${facts.copyCount}권` : null,
    book.publishedYear ? `${book.publishedYear}년 발행` : null,
  ].filter((part): part is string => part !== null)
  return parts.length > 0 ? parts.join(' · ') : null
}

/** 서가 안의 위치. 점검 결과는 가운데 단에만 놓이므로 단은 쓰지 않는다. */
export function locationText(shelfCode: string, detectedOrder: number): string {
  return `${shelfCode} · 왼쪽에서 ${detectedOrder}번째`
}

/** 저장할 것이 있는가: 조치를 골랐고 저장된 값과 다르다. */
export function isDirty(
  saved: DisposalDecisionResponse | null,
  form: { decision: DisposalDecision | null; memo: string },
): boolean {
  if (form.decision === null) return false
  return !saved || saved.decision !== form.decision || (saved.memo ?? '') !== form.memo.trim()
}

export function saveErrorText(error: unknown): string {
  if (isApiError(error) && error.code === DISPOSAL_STALE_CODE) {
    return '다른 사서가 조치를 바꿔 보내지 않았습니다. 바뀐 내용을 확인해 주세요.'
  }
  const blocked = describeBlocked(error)
  if (blocked) return blocked
  // Backend 오류 응답이 아니면 네트워크 오류다.
  if (!isApiError(error)) return '서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.'
  if (error.code === ERROR_CODE.DISPOSAL_EVALUATION_NOT_COMPLETED) {
    return '가치평가가 완료되지 않은 회차라 폐기 조치를 저장하지 않았습니다. 평가 상태를 다시 확인합니다.'
  }
  if (error.code === ERROR_CODE.DISPOSAL_NOT_CANDIDATE) return '더 이상 폐기 검토 후보가 아니라 저장할 수 없습니다.'
  if (error.code === ERROR_CODE.EVALUATION_NOT_FOUND) return '종합 평가 결과를 찾을 수 없습니다.'
  if (error.code === ERROR_CODE.CONCURRENT_UPDATE) return '다른 사서가 먼저 저장했습니다. 다시 불러온 뒤 시도해 주세요.'
  if (error.code === ERROR_CODE.FORBIDDEN) return '사서만 조치 결과를 저장할 수 있습니다.'
  if (error.code === ERROR_CODE.INVALID_INPUT) return '입력값을 확인해 주세요. 메모는 500자까지 쓸 수 있습니다.'
  return '조치 결과를 저장하지 못했습니다. 다시 시도해 주세요.'
}
