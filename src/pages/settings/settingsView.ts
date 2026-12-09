import { isApiError, ERROR_CODE } from '@/api/ApiError'
import {
  CRITERION_TYPES,
  type CriterionType,
  type EvaluationSettingsResponse,
  type EvaluationSettingsUpdateRequest,
} from '@/types/evaluation/settings'

/** 가중치 1.0 = 10000 (만분율, API의 소수 넷째 자리) */
export const WEIGHT_SCALE = 10_000

export const CRITERION_LABEL: Record<CriterionType, { name: string; hint: string }> = {
  DEMAND: { name: '수요성', hint: '대출 이력' },
  RARITY: { name: '희소성', hint: '대체 불가성' },
  DUPLICATION: { name: '중복성', hint: '복본 현황' },
  CONTENT_VALIDITY: { name: '내용 유효성', hint: '시의성' },
}

/** 편집 중인 기준. threshold는 점(0~100, 소수 둘째 자리), weights는 만분율 정수(0~10000)다. */
export interface SettingsDraft {
  threshold: number
  weights: Record<CriterionType, number>
}

/** Backend 기본값(EvaluationSettingsService.defaults): 기준 50점, 모든 평가축 25% */
export const DEFAULT_DRAFT: Readonly<SettingsDraft> = {
  threshold: 50,
  weights: { DEMAND: 2500, RARITY: 2500, DUPLICATION: 2500, CONTENT_VALIDITY: 2500 },
}

/** 소수 둘째 자리로 맞춘다(부동소수 오차 제거). */
function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/** 저장된 상대 강도는 0~100이고 화면에서는 0~10점으로 표시한다. */
export const STRENGTH_PER_POINT = 10

export function strengthsFromWeights(weights: SettingsDraft['weights']): Record<CriterionType, number> {
  const scale = Math.max(2 * WEIGHT_SCALE / CRITERION_TYPES.length, ...Object.values(weights))
  const strengths = { ...weights }
  for (const type of CRITERION_TYPES) strengths[type] = weights[type] * 100 / scale
  return strengths
}

/** 버림 뒤 남은 만분율 단위를 소수 잔여가 큰 축부터 나눠 표시·미리보기·저장의 합을 일치시킨다. */
export function weightsFromStrengths(strengths: Record<CriterionType, number>): SettingsDraft['weights'] {
  const total = CRITERION_TYPES.reduce((sum, type) => sum + strengths[type], 0)
  if (total === 0) return { ...DEFAULT_DRAFT.weights }

  const weights = { ...DEFAULT_DRAFT.weights }
  let remaining = WEIGHT_SCALE
  const remainders = CRITERION_TYPES.map((type) => {
    const exact = strengths[type] * WEIGHT_SCALE / total
    weights[type] = Math.floor(exact)
    remaining -= weights[type]
    return { type, fraction: exact - weights[type] }
  })
  remainders.sort((a, b) => b.fraction - a.fraction)
  for (const { type } of remainders.slice(0, remaining)) weights[type]++
  return weights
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
  // 배포 전 응답이 캐시에 남아 있으면 현재 사용하는 항목끼리만 비율을 다시 맞춘다.
  const legacy = settings.weights.some((w) => !CRITERION_TYPES.includes(w.criterion))
  return { threshold: round2(settings.disposalThreshold), weights: legacy ? weightsFromStrengths(weights) : weights }
}

export function toRequest(draft: SettingsDraft): EvaluationSettingsUpdateRequest {
  return {
    disposalThreshold: draft.threshold,
    weights: CRITERION_TYPES.map((criterion) => ({ criterion, weight: draft.weights[criterion] / WEIGHT_SCALE })),
  }
}

export interface ScoreControls {
  threshold: number
  strengths: Record<CriterionType, number>
}

/** 부호를 붙인 변화량. 0이면 부호 없이 0이다. */
export function signed(delta: number, unit: string): string {
  const value = round2(delta)
  return `${value > 0 ? '+' : value < 0 ? '-' : ''}${formatNumber(Math.abs(value))}${unit}`
}

export interface DraftChanges {
  threshold: { from: number; to: number } | null
  /** 바뀐 평가축만, 평가축 순서대로. delta는 화면에 표시된 중요도 점수의 차이다. */
  weights: { criterion: CriterionType; delta: number }[]
}

export function diffScores(saved: ScoreControls, draft: ScoreControls): DraftChanges {
  return {
    threshold: saved.threshold === draft.threshold ? null : { from: saved.threshold, to: draft.threshold },
    weights: CRITERION_TYPES.map((criterion) => ({
      criterion,
      delta: round2(round2(draft.strengths[criterion] / STRENGTH_PER_POINT) - round2(saved.strengths[criterion] / STRENGTH_PER_POINT)),
    })).filter(({ delta }) => delta !== 0),
  }
}

/** 예상 후보 수의 변화 표시 */
export function previewDeltaText(current: number, next: number): string {
  return current === next ? '(변동 없음)' : `(${signed(next - current, '권')})`
}

export const SAVE_ERROR_TEXT = {
  offline: '네트워크 연결을 확인한 후 다시 시도해 주세요.',
  invalidWeights: '가중치 설정을 저장하지 못했습니다. 다시 시도해 주세요.',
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

// ---- 분류별 세부 가중치(화면 전용) ----
// Backend에는 아직 분류별 가중치가 없어 종합 평가에는 전체 공통 가중치만 쓰인다. 분류별 값은 이 브라우저에만 보관한다.

/** 한국십진분류(KDC) 주류. 청구기호의 분류기호 첫 자리로 나눈다. */
export const BOOK_CATEGORIES = [
  { code: '000', name: '총류' },
  { code: '100', name: '철학' },
  { code: '200', name: '종교' },
  { code: '300', name: '사회과학' },
  { code: '400', name: '자연과학' },
  { code: '500', name: '기술과학' },
  { code: '600', name: '예술' },
  { code: '700', name: '언어' },
  { code: '800', name: '문학' },
  { code: '900', name: '역사' },
] as const

export type CategoryCode = (typeof BOOK_CATEGORIES)[number]['code']

/** 분류별로 따로 정한 가중치(상대 강도 0~100). 없는 분류는 전체 공통 가중치를 따른다. */
export type CategoryStrengths = Partial<Record<CategoryCode, ScoreControls['strengths']>>

export function categoryName(code: CategoryCode): string {
  return BOOK_CATEGORIES.find((c) => c.code === code)?.name ?? code
}

/** 저장된 값과 다른 분류(따로 정하기 시작했거나, 값을 바꿨거나, 공통으로 되돌린 분류). 분류 순서대로 돌려준다. */
export function changedCategories(saved: CategoryStrengths, draft: CategoryStrengths): CategoryCode[] {
  return BOOK_CATEGORIES.map((c) => c.code).filter((code) => {
    const a = saved[code]
    const b = draft[code]
    if (!a || !b) return a !== b
    return CRITERION_TYPES.some((type) => a[type] !== b[type])
  })
}

/** 저장소에서 읽은 값을 검증한다. 알 수 없는 분류나 범위를 벗어난 값은 버린다. */
export function parseCategoryStrengths(value: unknown): CategoryStrengths {
  const result: CategoryStrengths = {}
  if (typeof value !== 'object' || value === null) return result
  for (const { code } of BOOK_CATEGORIES) {
    const item = (value as Record<string, unknown>)[code] as Record<string, unknown> | undefined
    if (item && CRITERION_TYPES.every((type) => {
      const score = item[type]
      return typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 100
    })) {
      result[code] = Object.fromEntries(CRITERION_TYPES.map((type) => [type, item[type] as number])) as ScoreControls['strengths']
    }
  }
  return result
}
