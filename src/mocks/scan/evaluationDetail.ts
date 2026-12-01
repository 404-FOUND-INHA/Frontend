import { CRITERION_TYPES, type CriterionType } from '@/types/evaluation/settings'
import type { EvaluationAxis, EvaluationDetailResponse } from '@/types/scan/evaluation'
import { shelfInfo } from './evaluations'
import type { MockBook, MockData, MockEvaluation } from './types'

// 평가 근거 상세의 고정 fixture. 평가를 실행하지 않는다. 저장된 종합 점수·판정은 그대로 쓰고, 평가축 점수와 근거 문장은
// 화면 확인용으로 만든 값이다(실제 계산 결과가 아니다).
// - 판정이 있는 도서: 종합 평가보다 먼저 저장된 JEV 결과가 있다.
// - 평가 불가 도서: JEV 결과가 없어 JEV 축이 빠진다. LATE_JEV의 도서는 종합 평가 뒤에 JEV 결과가 저장됐다.

const JEV_AXES: readonly CriterionType[] = ['RARITY', 'CONTENT_VALIDITY']
const AXIS_LABEL: Record<CriterionType, string> = {
  DEMAND: '수요성',
  RARITY: '희소성',
  DUPLICATION: '중복성',
  CONTENT_VALIDITY: '내용 유효성',
  PHYSICAL_CONDITION: '물리적 상태',
}
/** 종합 점수에서의 차이. 기본 가중치로 합치면 0이라 종합 점수와 어긋나 보이지 않는다. */
const OFFSET: Record<CriterionType, number> = {
  DEMAND: 4,
  RARITY: -3,
  DUPLICATION: -3,
  CONTENT_VALIDITY: 4,
  PHYSICAL_CONDITION: -4,
}
const BASE_WITHOUT_SCORE = 40
/** 종합 평가 뒤에 JEV 결과가 저장된 도서: [회차 ID, 도서 ID, 저장 시각] */
const LATE_JEV: readonly [number, number, string][] = [[5, 293, '2026-06-23T09:00:00']]
const JEV_MODEL = 'jev-mock'

const round2 = (value: number) => Math.round(value * 100) / 100
const scoreOf = (type: CriterionType, base: number) => round2(Math.min(100, Math.max(0, base + OFFSET[type])))

function jevOf(e: MockEvaluation): EvaluationDetailResponse['jev'] {
  const late = LATE_JEV.find(([sessionId, bookId]) => sessionId === e.sessionId && bookId === e.bookId)
  if (!late && e.candidateStatus === 'NOT_EVALUABLE') return null
  const evaluatedAt = late ? late[2] : `${e.evaluatedAt.slice(0, 10)}T09:00:00`
  return { evaluationId: 100_000 + e.id, modelVersion: JEV_MODEL, evaluatedAt }
}

function toAxis(type: CriterionType, e: MockEvaluation): EvaluationAxis {
  const normalizedScore = scoreOf(type, e.finalScore ?? BASE_WITHOUT_SCORE)
  if (!JEV_AXES.includes(type)) {
    return {
      criterionType: type,
      evaluatorType: 'BACKEND',
      modelVersion: e.profileVersion,
      rawScore: normalizedScore,
      normalizedScore,
      confidence: null,
      selectedGrade: null,
      probabilityDistribution: null,
    }
  }
  const rawScore = round2(normalizedScore / 25)
  const selectedGrade = Math.round(rawScore)
  const neighbor = selectedGrade === 4 ? 3 : selectedGrade + 1
  return {
    criterionType: type,
    evaluatorType: 'JEV',
    modelVersion: JEV_MODEL,
    rawScore,
    normalizedScore,
    confidence: 0.8,
    selectedGrade,
    probabilityDistribution: Object.fromEntries(
      [0, 1, 2, 3, 4].map((grade) => [String(grade), grade === selectedGrade ? 0.8 : grade === neighbor ? 0.2 : 0]),
    ),
  }
}

function reasonOf(e: MockEvaluation): string {
  if (e.finalScore === null) {
    const missing = JEV_AXES.map((type) => AXIS_LABEL[type]).join(', ')
    return `점수가 없는 평가축이 있어 종합 점수를 계산하지 않았습니다. 없는 평가축: ${missing} (평가 설정 ${e.profileVersion})`
  }
  const verdict = e.candidateStatus === 'DISPOSAL_REVIEW' ? '폐기 검토 후보입니다' : '보존합니다'
  return [
    `종합 점수 ${e.finalScore.toFixed(2)}점으로 ${verdict}. (평가 설정 ${e.profileVersion}, Mock 시험용 설명)`,
    ...CRITERION_TYPES.map((type) => `- ${AXIS_LABEL[type]} ${scoreOf(type, e.finalScore as number).toFixed(2)}점`),
  ].join('\n')
}

/** 저장된 종합 평가 한 건의 상세. 도서 정보와 서가는 현재 원장의 값이다. */
export function buildEvaluationDetail(
  data: MockData,
  evaluation: MockEvaluation,
  book: MockBook,
  author: string | null,
): EvaluationDetailResponse {
  const jev = jevOf(evaluation)
  return {
    sessionId: evaluation.sessionId,
    book: {
      bookId: book.id,
      registrationNo: book.registrationNo,
      title: book.title,
      author,
      callNumber: book.callNumber,
      lifecycleStatus: book.lifecycleStatus,
      loanStatus: book.loanStatus,
    },
    shelf: shelfInfo(data, book.currentShelfId),
    composite: {
      evaluationId: evaluation.id,
      finalScore: evaluation.finalScore,
      candidateStatus: evaluation.candidateStatus,
      profileVersion: evaluation.profileVersion,
      reason: reasonOf(evaluation),
      evaluatedAt: evaluation.evaluatedAt,
    },
    jev,
    axes: CRITERION_TYPES.filter((type) => jev !== null || !JEV_AXES.includes(type)).map((type) =>
      toAxis(type, evaluation),
    ),
  }
}
