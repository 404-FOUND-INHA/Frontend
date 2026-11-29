import { describe, expect, it } from 'vitest'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import type { CriterionWeight } from '@/types/evaluation/settings'
import { buildPreview, countByStatus } from './preview'
import { getPreviewScores, type PreviewBookScores } from './previewScores'
import { SEED_PROFILE } from './settingsStore'

const AXES = ['DEMAND', 'RARITY', 'DUPLICATION', 'CONTENT_VALIDITY', 'PHYSICAL_CONDITION'] as const

function weights(...values: number[]): CriterionWeight[] {
  return AXES.map((criterion, i) => ({ criterion, weight: values[i] }))
}

function book(scores: Partial<PreviewBookScores['scores']>, fill = 0): PreviewBookScores {
  return {
    bookId: 1,
    scores: { DEMAND: fill, RARITY: fill, DUPLICATION: fill, CONTENT_VALIDITY: fill, PHYSICAL_CONDITION: fill, ...scores },
  }
}

const EQUAL = weights(0.2, 0.2, 0.2, 0.2, 0.2)

describe('판정별 도서 수', () => {
  it('종합 점수가 기준 점수 이상이면 후보다 (경계값 포함)', () => {
    expect(countByStatus([book({}, 50), book({}, 49)], EQUAL, 50)).toEqual({ disposalReview: 1, keep: 1, notEvaluable: 0 })
  })

  it('소수 기준 점수와 소수 가중치로도 계산한다', () => {
    expect(countByStatus([book({}, 63), book({}, 62)], EQUAL, 62.5).disposalReview).toBe(1)
    // 100×0.3333 + 100×0.3333 + 100×0.3334 = 100
    expect(countByStatus([book({}, 100)], weights(0.3333, 0.3333, 0.3334, 0, 0), 100).disposalReview).toBe(1)
  })

  it('종합 점수의 소수 부분까지 비교한다: 100×0.01 + 99×0.99 = 99.01', () => {
    const w = weights(0.01, 0.99, 0, 0, 0)
    expect(countByStatus([book({ DEMAND: 100, RARITY: 99 })], w, 99).disposalReview).toBe(1)
    expect(countByStatus([book({ DEMAND: 100, RARITY: 99 })], w, 100).keep).toBe(1)
  })

  it('부동소수 오차 없이 계산한다 (0.1 + 0.2 형태의 가중치)', () => {
    expect(countByStatus([book({}, 30)], weights(0.1, 0.2, 0.7, 0, 0), 30).disposalReview).toBe(1)
  })

  it('가중치가 0보다 큰 평가축의 점수가 없으면 평가 불가이고, 가중치가 0이면 계산한다', () => {
    const missing = book({ RARITY: null }, 100)
    expect(countByStatus([missing], EQUAL, 50)).toEqual({ disposalReview: 0, keep: 0, notEvaluable: 1 })
    expect(countByStatus([missing], weights(0.4, 0, 0.2, 0.2, 0.2), 50).disposalReview).toBe(1)
  })
})

describe('미리보기 Mock', () => {
  it('같은 점수로 현재 기준과 요청 기준을 각각 계산하고 회차 정보를 돌려준다', () => {
    const active = { disposalThreshold: SEED_PROFILE.disposalThreshold, weights: SEED_PROFILE.weights }
    const result = buildPreview({ disposalThreshold: 55, weights: weights(0.35, 0.2, 0.15, 0.15, 0.15) }, active)
    const total = getPreviewScores().books.length
    expect(result).toMatchObject({ sessionName: '2026년 1학기 정기 장서점검', zone: '인문과학정보실', evaluatedBooks: total })
    for (const counts of [result.current, result.preview]) {
      expect(counts.disposalReview + counts.keep + counts.notEvaluable).toBe(total)
    }
    expect(result.preview.disposalReview).toBeGreaterThan(result.current.disposalReview)
  })

  it('요청 검증은 설정 저장과 같고, fixture 밖의 회차는 404다', () => {
    const active = { disposalThreshold: 50, weights: EQUAL }
    const error = (fn: () => unknown) => {
      try {
        fn()
      } catch (e) {
        return e
      }
      return null
    }
    expect(error(() => buildPreview({ disposalThreshold: 50, weights: weights(0.3, 0.2, 0.2, 0.2, 0.2) }, active))).toMatchObject({
      code: ERROR_CODE.EVALUATION_INVALID_WEIGHTS,
    })
    const notFound = error(() => buildPreview({ disposalThreshold: 50, weights: EQUAL, sessionId: 999 }, active))
    expect(notFound).toBeInstanceOf(ApiError)
    expect(notFound).toMatchObject({ status: 404, code: ERROR_CODE.SCAN_SESSION_NOT_FOUND })
  })
})
