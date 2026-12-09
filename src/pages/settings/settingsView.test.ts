import { describe, expect, it } from 'vitest'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import { DEFAULT_SETTINGS, SEED_PROFILE } from '@/mocks/evaluation/settingsStore'
import type { EvaluationSettingsResponse } from '@/types/evaluation/settings'
import {
  BOOK_CATEGORIES,
  DEFAULT_DRAFT,
  SAVE_ERROR_TEXT,
  diffScores,
  categoryName,
  changedCategories,
  formatConfiguredDate,
  formatNumber,
  parseCategoryStrengths,
  previewDeltaText,
  saveErrorText,
  signed,
  toDraft,
  toRequest,
  strengthsFromWeights,
  weightsFromStrengths,
  type SettingsDraft,
} from './settingsView'

const SEED_RESPONSE: EvaluationSettingsResponse = {
  ...SEED_PROFILE,
  isDefault: false,
  weights: SEED_PROFILE.weights.map((w) => ({ ...w })),
}

const SEED_DRAFT: SettingsDraft = {
  threshold: 60,
  weights: { DEMAND: 3000, RARITY: 2000, DUPLICATION: 2000, CONTENT_VALIDITY: 3000 },
}

describe('초안 변환', () => {
  it('응답의 가중치(0~1)를 만분율로 바꾼다', () => {
    expect(toDraft(SEED_RESPONSE)).toStrictEqual(SEED_DRAFT)
    expect(toDraft(DEFAULT_SETTINGS)).toStrictEqual(DEFAULT_DRAFT)
  })

  it('요청은 모든 평가축을 평가축 순서대로 0~1로 보낸다', () => {
    expect(toRequest(SEED_DRAFT)).toStrictEqual({ disposalThreshold: 60, weights: SEED_RESPONSE.weights })
  })

  it('이전 설정에서 제외된 지표의 비중은 남은 네 항목에 비례 배분한다', () => {
    const previous = { ...SEED_RESPONSE, weights: [
      ...SEED_RESPONSE.weights.map((w) => ({ ...w, weight: w.weight * 0.8 })),
      { criterion: 'PHYSICAL_CONDITION', weight: 0.2 },
    ] } as EvaluationSettingsResponse
    expect(toDraft(previous)).toEqual(SEED_DRAFT)
    expect(toRequest(toDraft(previous)).weights).toEqual(SEED_RESPONSE.weights)
  })

  it('응답에 없는 평가축은 0이다', () => {
    const draft = toDraft({ ...SEED_RESPONSE, weights: [{ criterion: 'DEMAND', weight: 1 }] })
    expect(draft.weights).toStrictEqual({ DEMAND: 10000, RARITY: 0, DUPLICATION: 0, CONTENT_VALIDITY: 0 })
  })

  it('슬라이더 단위에 맞지 않는 값도 반올림하지 않고 보존한다', () => {
    const response: EvaluationSettingsResponse = {
      ...SEED_RESPONSE,
      disposalThreshold: 62.5,
      weights: [
        { criterion: 'DEMAND', weight: 0.3333 },
        { criterion: 'RARITY', weight: 0.3333 },
        { criterion: 'DUPLICATION', weight: 0.3334 },
        { criterion: 'CONTENT_VALIDITY', weight: 0 },
      ],
    }
    const draft = toDraft(response)
    expect(draft.threshold).toBe(62.5)
    expect(weightsFromStrengths(strengthsFromWeights(draft.weights))).toEqual(draft.weights)
    expect(toRequest(draft)).toStrictEqual({ disposalThreshold: 62.5, weights: response.weights })
  })

  it('가중치만 바꿔 저장해도 소수 기준 점수는 그대로 보낸다', () => {
    const saved = toDraft({ ...SEED_RESPONSE, disposalThreshold: 62.5 })
    const edited = { ...saved, weights: { ...saved.weights, DEMAND: 3500, DUPLICATION: 1500 } }
    expect(toRequest(edited).disposalThreshold).toBe(62.5)
  })

  it('기준 점수만 바꿔 저장하면 건드리지 않은 가중치는 원래 값 그대로이고, 변경 내역에도 나오지 않는다', () => {
    const response: EvaluationSettingsResponse = {
      ...SEED_RESPONSE,
      weights: [
        { criterion: 'DEMAND', weight: 0.2049 },
        { criterion: 'RARITY', weight: 0.1951 },
        { criterion: 'DUPLICATION', weight: 0.2 },
        { criterion: 'CONTENT_VALIDITY', weight: 0.4 },
      ],
    }
    const saved = toDraft(response)
    const edited = { ...saved, threshold: 55 }
    expect(toRequest(edited).weights).toStrictEqual(response.weights)
    const strengths = strengthsFromWeights(saved.weights)
    expect(diffScores({ threshold: saved.threshold, strengths }, { threshold: edited.threshold, strengths }))
      .toStrictEqual({ threshold: { from: 60, to: 55 }, weights: [] })
  })

  it('표시용 점수는 소수 둘째 자리까지 보인다', () => {
    expect(formatNumber(62.5)).toBe('62.5')
    expect(formatNumber(60)).toBe('60')
    expect(formatNumber(33.333)).toBe('33.33')
  })
})

describe('상대 중요도와 반영 비율', () => {
  const center = strengthsFromWeights(DEFAULT_DRAFT.weights)

  it('기본값에서는 모든 슬라이더가 중앙이고 각 비율은 25%다', () => {
    expect(Object.values(center)).toEqual([50, 50, 50, 50])
    expect(weightsFromStrengths(center)).toEqual(DEFAULT_DRAFT.weights)
  })

  it('한 축만 두 배로 높여도 모든 비율을 정규화하고 반올림 잔여를 처리한다', () => {
    const weights = weightsFromStrengths({ ...center, DEMAND: 100 })
    expect(Object.values(weights)).toEqual([4000, 2000, 2000, 2000])
    expect(Object.values(weights).reduce((sum, value) => sum + value)).toBe(10000)
  })

  it('모두 최소인 경우 균등 비율을 사용하고 한 축만 양수이면 해당 축에 100%를 준다', () => {
    const zero = { DEMAND: 0, RARITY: 0, DUPLICATION: 0, CONTENT_VALIDITY: 0 }
    expect(weightsFromStrengths(zero)).toEqual(DEFAULT_DRAFT.weights)
    expect(weightsFromStrengths({ ...zero, RARITY: 1 })).toEqual({ ...zero, RARITY: 10000 })
  })

  it('높은 비율과 소수점이 있는 기존 설정도 범위 안에 표시하고 정확하게 복원한다', () => {
    const weights = { ...DEFAULT_DRAFT.weights, DEMAND: 8701, RARITY: 1298, DUPLICATION: 1, CONTENT_VALIDITY: 0 }
    const strengths = strengthsFromWeights(weights)
    expect(Math.max(...Object.values(strengths))).toBe(100)
    expect(weightsFromStrengths(strengths)).toEqual(weights)
  })
})

describe('변경 내역', () => {
  const saved = { threshold: 60, strengths: strengthsFromWeights(SEED_DRAFT.weights) }
  it('같은 값이면 변경이 없다', () => {
    expect(diffScores(saved, structuredClone(saved))).toStrictEqual({ threshold: null, weights: [] })
  })

  it('바뀐 기준 점수와 평가축만 평가축 순서로 돌려준다', () => {
    const next = { threshold: 55, strengths: { ...saved.strengths, DEMAND: 65, DUPLICATION: 35 } }
    expect(diffScores(saved, next)).toStrictEqual({
      threshold: { from: 60, to: 55 },
      weights: [
        { criterion: 'DEMAND', delta: 0.5 },
        { criterion: 'DUPLICATION', delta: -0.5 },
      ],
    })
  })

  it('부호를 붙여 표시한다', () => {
    expect(signed(5, '%')).toBe('+5%')
    expect(signed(-5, '점')).toBe('-5점')
    expect(signed(0, '권')).toBe('0권')
    expect(signed(62.57 - 60, '점')).toBe('+2.57점') // 부동소수 오차(2.5700000000000003)를 지운다
    expect(previewDeltaText(12, 12)).toBe('(변동 없음)')
    expect(previewDeltaText(12, 18)).toBe('(+6권)')
    expect(previewDeltaText(12, 9)).toBe('(-3권)')
  })
})

describe('저장 오류 문구', () => {
  const apiError = (status: number, code: string) => new ApiError(status, { code, message: 'x', errors: [] })

  it.each([
    [apiError(400, ERROR_CODE.EVALUATION_INVALID_WEIGHTS), SAVE_ERROR_TEXT.invalidWeights],
    [apiError(403, ERROR_CODE.FORBIDDEN), SAVE_ERROR_TEXT.forbidden],
    [apiError(400, ERROR_CODE.INVALID_INPUT), SAVE_ERROR_TEXT.invalidInput],
    [apiError(500, ERROR_CODE.INTERNAL_SERVER_ERROR), SAVE_ERROR_TEXT.generic],
    [new Error('network'), SAVE_ERROR_TEXT.generic],
  ])('%s', (error, text) => {
    expect(saveErrorText(error)).toBe(text)
  })

  it('오프라인이면 네트워크 안내가 우선이다', () => {
    expect(saveErrorText(apiError(400, ERROR_CODE.EVALUATION_INVALID_WEIGHTS), false)).toBe(SAVE_ERROR_TEXT.offline)
  })
})

describe('저장 시각 표시', () => {
  it('날짜만 점으로 구분해 보여 준다', () => {
    expect(formatConfiguredDate('2026-11-09T10:00:00')).toBe('2026.11.09')
    expect(formatConfiguredDate(null)).toBeNull()
  })
})

describe('분류별 세부 가중치', () => {
  const common = { DEMAND: 50, RARITY: 50, DUPLICATION: 50, CONTENT_VALIDITY: 50 }

  it('따로 정하기 시작한 분류, 값을 바꾼 분류, 공통으로 되돌린 분류를 분류 순서대로 찾는다', () => {
    const saved = { '800': common, '900': common }
    const draft = { '100': common, '800': { ...common, DEMAND: 80 } }
    expect(changedCategories(saved, draft)).toEqual(['100', '800', '900'])
    expect(changedCategories(saved, { '800': { ...common }, '900': common })).toEqual([])
  })

  it('저장소 값은 알려진 분류와 0~100 범위의 값만 받아들인다', () => {
    expect(parseCategoryStrengths({ '800': common, '999': common, '100': { ...common, DEMAND: 120 } })).toEqual({ '800': common })
    expect(parseCategoryStrengths(null)).toEqual({})
    expect(parseCategoryStrengths({ '800': { DEMAND: 10 } })).toEqual({})
  })

  it('분류 이름', () => {
    expect(BOOK_CATEGORIES).toHaveLength(10)
    expect(categoryName('800')).toBe('문학')
  })
})
