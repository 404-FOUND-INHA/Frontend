import { describe, expect, it } from 'vitest'
import type { EvaluationAxis, EvaluationContribution } from '@/types/evaluation/detail'
import type { CriterionType } from '@/types/evaluation/settings'
import { barSegments, basisText, evidenceRows, marginText, placeText, weightText } from './evidenceView'

const contribution = (
  criterionType: CriterionType,
  score: number | null,
  weight: number | null,
  basis: string | null = null,
): EvaluationContribution => ({ criterionType, score, weight, contribution: null, basis })
const axis = (criterionType: CriterionType, normalizedScore: number | null): EvaluationAxis => ({
  criterionType,
  evaluatorType: 'BACKEND',
  modelVersion: null,
  rawScore: null,
  normalizedScore,
  confidence: null,
  selectedGrade: null,
  probabilityDistribution: null,
})

describe('세부 근거 평가축', () => {
  it('평가에 반영한 값에서 점수와 가중치가 있는 평가축만, 화면 순서(수요성·중복성·희소성·내용 유효성)로 고른다', () => {
    const rows = evidenceRows({
      axes: [],
      contributions: [
        contribution('RARITY', 75, 0.25, 'JEV 단계 3'),
        contribution('CONTENT_VALIDITY', 68, 0.2),
        contribution('DEMAND', 82, 0.35, '최근 3년 대출 0건'),
        contribution('DUPLICATION', 85, 0.2),
        contribution('PHYSICAL_CONDITION' as CriterionType, 10, 0.2), // 이전 응답에서도 숨긴다.
      ],
    })
    expect(rows.map((r) => r.name)).toEqual(['수요성', '중복성', '희소성', '내용 유효성'])
    expect(rows[0]).toMatchObject({ score: 82, weight: 0.35, basis: '최근 3년 대출 0건' })
  })

  it('점수가 없는 평가축은 뺀다', () => {
    const rows = evidenceRows({ axes: [], contributions: [contribution('DEMAND', null, null), contribution('RARITY', 60, 0.5)] })
    expect(rows.map((r) => r.type)).toEqual(['RARITY'])
  })

  it('반영한 값이 없으면 평가축 결과의 점수만 쓰고 비중·근거는 비운다', () => {
    const rows = evidenceRows({ contributions: [], axes: [axis('RARITY', 70), axis('DEMAND', 40), axis('DUPLICATION', null)] })
    expect(rows).toEqual([
      { type: 'DEMAND', name: '수요성', score: 40, weight: null, basis: null },
      { type: 'RARITY', name: '희소성', score: 70, weight: null, basis: null },
    ])
  })

  it('반영 비중은 퍼센트로, 정수가 아니면 소수 첫째 자리까지 보여 준다', () => {
    expect(weightText(0.35)).toBe('35%')
    expect(weightText(0.2)).toBe('20%')
    expect(weightText(1 / 3)).toBe('33.3%')
    expect(weightText(0)).toBe('0%')
  })
})

describe('평가 근거 문장', () => {
  it('JEV 근거는 읽기 쉽게 바꾸고 나머지는 그대로 쓴다', () => {
    expect(basisText('JEV 단계 3, 신뢰도 0.8200')).toBe('AI 평가 3단계 · 신뢰도 82%')
    expect(basisText('JEV 단계 2')).toBe('AI 평가 2단계')
    expect(basisText('JEV')).toBe('AI 평가')
    expect(basisText('최근 3년 대출 0건, 마지막 대출일 없음 (누적 5건)')).toBe('최근 3년 대출 0건, 마지막 대출일 없음 (누적 5건)')
    expect(basisText(null)).toBe('근거 정보 없음')
  })
})

describe('기준 점수와의 차이', () => {
  it('초과·미달·같음을 문구로 보여 주고 기준을 모르면 없다', () => {
    expect(marginText(78, 60)).toBe('기준 60점 대비 +18점 초과')
    expect(marginText(55.5, 60)).toBe('기준 60점 대비 -4.5점 미달')
    expect(marginText(60, 60)).toBe('기준 60점과 같음')
    expect(marginText(78, null)).toBeNull()
  })

  it('막대는 기준 점수까지를 아래(파랑), 넘은 부분을 위(주황)로 나눈다', () => {
    expect(barSegments(82, 60)).toEqual({ base: 60, over: 22 })
    expect(barSegments(45, 60)).toEqual({ base: 45, over: 0 })
    expect(barSegments(130, 60)).toEqual({ base: 60, over: 40 })
    expect(barSegments(70, null)).toEqual({ base: 70, over: 0 })
  })
})

describe('위치 문구', () => {
  it('자료실과 층을 함께, 서가가 없으면 없다', () => {
    const shelf = (zone: string | null, floorNo: number | null) =>
      ({ zone, floorNo }) as NonNullable<Parameters<typeof placeText>[0]>
    expect(placeText(shelf('정석학술정보관', 4))).toBe('정석학술정보관 4층')
    expect(placeText(shelf('정석학술정보관', null))).toBe('정석학술정보관')
    expect(placeText(shelf(null, 4))).toBeNull()
    expect(placeText(null)).toBeNull()
  })
})
