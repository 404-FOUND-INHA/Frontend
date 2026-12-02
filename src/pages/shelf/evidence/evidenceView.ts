import type { EvaluationAxis, EvaluationCandidateStatus, EvaluationDetailResponse } from '@/types/evaluation/detail'
import { CRITERION_TYPES, type CriterionType } from '@/types/evaluation/settings'
import { scoreText } from '../detail/disposalReviewView'

// 폐기 후보 세부 근거 화면의 표시 값(순수 함수).

/** 화면의 평가축 순서(수요성, 중복성, 희소성, 내용 유효성, 물리적 상태). */
const DISPLAY_ORDER: readonly CriterionType[] = ['DEMAND', 'DUPLICATION', 'RARITY', 'CONTENT_VALIDITY', 'PHYSICAL_CONDITION']

export const AXIS_NAME: Record<CriterionType, string> = {
  DEMAND: '수요성',
  DUPLICATION: '중복성',
  RARITY: '희소성',
  CONTENT_VALIDITY: '내용 유효성',
  PHYSICAL_CONDITION: '물리적 상태',
}

export const STATUS_LABEL: Record<EvaluationCandidateStatus, string> = {
  DISPOSAL_REVIEW: '폐기 후보 도서',
  KEEP: '보존 도서',
  NOT_EVALUABLE: '평가 불가 도서',
  UNDECIDED: '판정 전 도서',
}

/** 막대 하나. weight·basis는 Backend가 평가에 쓴 값을 주지 못했을 때 null이다. */
export interface EvidenceRow {
  type: CriterionType
  name: string
  score: number
  /** 0~1 */
  weight: number | null
  basis: string | null
}

/**
 * 화면에 보여 줄 평가축. 평가에 반영한 값(contributions)이 있으면 그것을 쓰고, 없으면 평가축 결과(axes)의 점수만 쓴다.
 * 점수가 없는 평가축과 가중치가 0이라 종합 점수에 반영되지 않은 평가축은 뺀다.
 */
export function evidenceRows(detail: Pick<EvaluationDetailResponse, 'contributions' | 'axes'>): EvidenceRow[] {
  const rows: EvidenceRow[] = []
  if (detail.contributions.length > 0) {
    for (const c of detail.contributions) {
      if (c.score === null || c.weight === 0) continue
      rows.push({ type: c.criterionType, name: AXIS_NAME[c.criterionType], score: c.score, weight: c.weight, basis: c.basis })
    }
  } else {
    for (const axis of latestAxes(detail.axes)) {
      if (axis.normalizedScore === null) continue
      rows.push({ type: axis.criterionType, name: AXIS_NAME[axis.criterionType], score: axis.normalizedScore, weight: null, basis: null })
    }
  }
  return rows.sort((a, b) => DISPLAY_ORDER.indexOf(a.type) - DISPLAY_ORDER.indexOf(b.type))
}

/** 같은 평가축 결과가 여럿이면(JEV 원본과 Backend 계산) 앞의 것을 쓴다. */
function latestAxes(axes: EvaluationAxis[]): EvaluationAxis[] {
  return CRITERION_TYPES.map((type) => axes.find((axis) => axis.criterionType === type)).filter((a): a is EvaluationAxis => !!a)
}

/** 반영 비중: 0.35 → "35%". 정수가 아니면 소수 첫째 자리까지. */
export function weightText(weight: number): string {
  return `${scoreText(Math.round(weight * 1000) / 10)}%`
}

const JEV_BASIS = /^JEV(?: 단계 (\d+))?(?:, 신뢰도 (\d+(?:\.\d+)?))?$/

/** 평가 근거 문장. Backend의 JEV 근거("JEV 단계 3, 신뢰도 0.8200")는 읽기 쉽게 바꾸고, 나머지는 그대로 쓴다. */
export function basisText(basis: string | null): string {
  if (!basis) return '근거 정보 없음'
  const m = JEV_BASIS.exec(basis)
  if (!m) return basis
  const grade = m[1] === undefined ? null : `AI 평가 ${m[1]}단계`
  const confidence = m[2] === undefined ? null : `신뢰도 ${Math.round(Number(m[2]) * 100)}%`
  const text = [grade, confidence].filter(Boolean).join(' · ')
  return text || 'AI 평가'
}

/** 기준 점수와의 차이 문구: "기준 60점 대비 +18점 초과", 같으면 "기준 60점과 같음". 기준을 모르면 null. */
export function marginText(score: number, threshold: number | null): string | null {
  if (threshold === null) return null
  const diff = Math.round((score - threshold) * 10) / 10
  if (diff === 0) return `기준 ${scoreText(threshold)}점과 같음`
  return `기준 ${scoreText(threshold)}점 대비 ${diff > 0 ? '+' : '-'}${scoreText(Math.abs(diff))}점 ${diff > 0 ? '초과' : '미달'}`
}

/** 막대의 기준선 아래(base)와 위(over) 점수. 기준을 모르면 전체가 base다. */
export function barSegments(score: number, threshold: number | null): { base: number; over: number } {
  const value = Math.min(100, Math.max(0, score))
  if (threshold === null) return { base: value, over: 0 }
  return { base: Math.min(value, threshold), over: Math.max(0, value - threshold) }
}

/** 자료실과 층. 서가가 지정되지 않았으면 null. */
export function placeText(shelf: EvaluationDetailResponse['shelf']): string | null {
  if (!shelf?.zone) return null
  return shelf.floorNo === null ? shelf.zone : `${shelf.zone} ${shelf.floorNo}층`
}
