import { isApiError, ERROR_CODE } from '@/api/ApiError'
import type { PreviewBookScores } from '@/types/evaluation/preview'
import {
  CRITERION_TYPES,
  type CriterionType,
  type EvaluationSettingsResponse,
  type EvaluationSettingsUpdateRequest,
} from '@/types/evaluation/settings'

// 설정 화면의 순수 로직. 슬라이더는 기준 점수 1점, 가중치 5% 단위로 움직이지만, 초안은 API와 같은 정밀도로 값을 보관한다.
// 조회한 값이 슬라이더 단위에 맞지 않아도(예: 기준 62.5점, 가중치 0.3333) 사용자가 건드리지 않으면 그대로 저장되고,
// 합계 검사와 변경 비교도 그 값으로 한다. 반올림은 화면 표시에만 쓴다.

/** 가중치 1.0 = 10000 (만분율, API의 소수 넷째 자리) */
export const WEIGHT_SCALE = 10_000

export const CRITERION_LABEL: Record<CriterionType, { name: string; hint: string }> = {
  DEMAND: { name: '수요성', hint: '대출 이력' },
  RARITY: { name: '희소성', hint: '대체 불가성' },
  DUPLICATION: { name: '중복성', hint: '복본 현황' },
  CONTENT_VALIDITY: { name: '내용 유효성', hint: '시의성' },
  PHYSICAL_CONDITION: { name: '물리적 상태', hint: '훼손도' },
}

/** 편집 중인 기준. threshold는 점(0~100, 소수 둘째 자리), weights는 만분율 정수(0~10000)다. */
export interface SettingsDraft {
  threshold: number
  weights: Record<CriterionType, number>
}

/** Backend 기본값(EvaluationSettingsService.defaults): 기준 50점, 모든 평가축 20% */
export const DEFAULT_DRAFT: Readonly<SettingsDraft> = {
  threshold: 50,
  weights: { DEMAND: 2000, RARITY: 2000, DUPLICATION: 2000, CONTENT_VALIDITY: 2000, PHYSICAL_CONDITION: 2000 },
}

/** 소수 둘째 자리로 맞춘다(부동소수 오차 제거). */
function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/** 슬라이더의 %를 만분율로 바꾼다. */
export function percentToWeight(percent: number): number {
  return Math.round(percent * 100)
}

/** 만분율을 %로 바꾼다(소수 둘째 자리까지 정확하다). */
export function weightToPercent(weight: number): number {
  return weight / 100
}

/** 화면 표시용 숫자. 소수 둘째 자리까지 보이고 끝의 0은 지운다(62.50 → 62.5). */
export function formatNumber(value: number): string {
  return String(round2(value))
}

/** 응답을 초안으로 바꾼다. 값을 반올림하지 않으므로 다시 저장해도 원래 값이 유지된다. 응답에 없는 평가축은 0이다. */
export function toDraft(settings: EvaluationSettingsResponse): SettingsDraft {
  const weights = { ...DEFAULT_DRAFT.weights }
  for (const type of CRITERION_TYPES) {
    const item = settings.weights.find((w) => w.criterion === type)
    weights[type] = item ? Math.round(item.weight * WEIGHT_SCALE) : 0
  }
  return { threshold: round2(settings.disposalThreshold), weights }
}

export function toRequest(draft: SettingsDraft): EvaluationSettingsUpdateRequest {
  return {
    disposalThreshold: draft.threshold,
    weights: CRITERION_TYPES.map((criterion) => ({ criterion, weight: draft.weights[criterion] / WEIGHT_SCALE })),
  }
}

export function weightSum(draft: SettingsDraft): number {
  return CRITERION_TYPES.reduce((sum, type) => sum + draft.weights[type], 0)
}

export function isSameDraft(a: SettingsDraft, b: SettingsDraft): boolean {
  return a.threshold === b.threshold && CRITERION_TYPES.every((type) => a.weights[type] === b.weights[type])
}

/** 가중치 합계(만분율) 표시. 100%가 아니면 얼마나 넘거나 모자란지 함께 보여 준다. */
export function weightSumLabel(sum: number): { ok: boolean; text: string } {
  if (sum === WEIGHT_SCALE) return { ok: true, text: '100% 정상' }
  const total = formatNumber(weightToPercent(sum))
  const gap = formatNumber(weightToPercent(Math.abs(sum - WEIGHT_SCALE)))
  return { ok: false, text: `${total}% (${gap}% ${sum > WEIGHT_SCALE ? '초과' : '부족'})` }
}

/** 부호를 붙인 변화량. 0이면 부호 없이 0이다. */
export function signed(delta: number, unit: string): string {
  const value = round2(delta)
  return `${value > 0 ? '+' : value < 0 ? '-' : ''}${formatNumber(Math.abs(value))}${unit}`
}

export interface DraftChanges {
  threshold: { from: number; to: number } | null
  /** 바뀐 평가축만, 평가축 순서대로. delta는 %다. */
  weights: { criterion: CriterionType; delta: number }[]
}

export function diffDraft(saved: SettingsDraft, draft: SettingsDraft): DraftChanges {
  return {
    threshold: saved.threshold === draft.threshold ? null : { from: saved.threshold, to: draft.threshold },
    weights: CRITERION_TYPES.filter((type) => saved.weights[type] !== draft.weights[type]).map((criterion) => ({
      criterion,
      delta: weightToPercent(draft.weights[criterion] - saved.weights[criterion]),
    })),
  }
}

/**
 * 예상 폐기 검토 후보 수. Backend CompositeScoreCalculator와 같은 규칙이다:
 * 종합 점수 = Σ(점수 × 가중치)를 소수 둘째 자리에서 반올림(HALF_UP)하고, 기준 점수 이상이면 후보다.
 * 가중치가 0보다 큰 평가축의 점수가 없으면 평가 불가이며 후보에 넣지 않는다.
 * 부동소수 오차가 없도록 (점수 × 100) × 가중치(만분율)를 정수로 계산한다. 점수는 소수 둘째 자리까지라고 가정한다.
 */
export function countDisposalCandidates(books: readonly PreviewBookScores[], draft: SettingsDraft): number {
  // 종합 점수 × 100 (소수 둘째 자리까지의 정수) 과 기준 점수 × 100을 비교한다.
  const thresholdHundredths = Math.round(draft.threshold * 100)
  let count = 0
  for (const { scores } of books) {
    let sum = 0 // 종합 점수 × 1000000
    let evaluable = true
    for (const type of CRITERION_TYPES) {
      const weight = draft.weights[type]
      const score = scores[type]
      if (score === null) {
        if (weight > 0) evaluable = false
        continue
      }
      sum += Math.round(score * 100) * weight // (점수 × 100) × 가중치(만분율)
    }
    if (!evaluable) continue
    const finalHundredths = Math.floor((sum + WEIGHT_SCALE / 2) / WEIGHT_SCALE) // HALF_UP (sum ≥ 0)
    if (finalHundredths >= thresholdHundredths) count++
  }
  return count
}

/** 예상 후보 수의 변화 표시 */
export function previewDeltaText(current: number, next: number): string {
  return current === next ? '(변동 없음)' : `(${signed(next - current, '권')})`
}

/** 저장 버튼. 저장할 수 없는 이유가 합계 오류이면 그 이유를 라벨에 보여 준다. */
export function saveButtonState({
  dirty,
  sumOk,
  pending,
}: {
  dirty: boolean
  sumOk: boolean
  pending: boolean
}): { disabled: boolean; label: string; locked: boolean } {
  if (!sumOk) return { disabled: true, label: '저장 (합계 100% 필요)', locked: true }
  return { disabled: !dirty || pending, label: pending ? '저장 중…' : '저장', locked: false }
}

export const SAVE_ERROR_TEXT = {
  offline: '네트워크 연결을 확인한 후 다시 시도해 주세요.',
  invalidWeights: '가중치 설정이 올바르지 않습니다. 합계가 100%인지 확인해 주세요.',
  forbidden: '기준을 변경할 권한이 없습니다. 사서 계정으로 로그인해 주세요.',
  invalidInput: '입력한 값이 올바르지 않습니다.',
  generic: '기준을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.',
} as const

export function saveErrorText(error: unknown, online: boolean = true): string {
  if (!online) return SAVE_ERROR_TEXT.offline
  if (!isApiError(error)) return SAVE_ERROR_TEXT.generic
  switch (error.code) {
    case ERROR_CODE.EVALUATION_INVALID_WEIGHTS:
      return SAVE_ERROR_TEXT.invalidWeights
    case ERROR_CODE.FORBIDDEN:
      return SAVE_ERROR_TEXT.forbidden
    case ERROR_CODE.INVALID_INPUT:
      return SAVE_ERROR_TEXT.invalidInput
    default:
      return SAVE_ERROR_TEXT.generic
  }
}

/** 'YYYY-MM-DDTHH:mm:ss' → 'YYYY.MM.DD' */
export function formatConfiguredDate(configuredAt: string | null): string | null {
  const match = configuredAt?.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return match ? `${match[1]}.${match[2]}.${match[3]}` : null
}
