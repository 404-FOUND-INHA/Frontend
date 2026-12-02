import { ApiError, ERROR_CODE } from '@/api/ApiError'
import type { MockData, MockEvaluation } from '@/mocks/scan/types'
import { SEED_PROFILE } from '@/mocks/evaluation/settingsStore'
import type { EvaluationAxis, EvaluationContribution, EvaluationDetailResponse } from '@/types/evaluation/detail'
import { CRITERION_TYPES, type CriterionType } from '@/types/evaluation/settings'
import { shelfInfo } from './decisionStore'

// 도서 평가 상세(GET /api/scan-sessions/{sessionId}/books/{bookId}/evaluation)의 Mock.
// 종합 결과는 시드에서 읽는다. 시드에는 평가축별 점수가 없어, axes와 jev는 화면 확인용으로 만든 시험 값이다(실제 계산
// 결과가 아니다). 판정이 있는 도서는 종합 평가보다 먼저 저장된 JEV 결과가 있고, 평가 불가 도서는 JEV 축이 빠진다.
// LATE_JEV의 도서는 종합 평가 뒤에 JEV 결과가 저장됐다.

const JEV_AXES: readonly CriterionType[] = ['RARITY', 'CONTENT_VALIDITY']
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

function jevOf(e: MockEvaluation): EvaluationDetailResponse['jev'] {
  const late = LATE_JEV.find(([sessionId, bookId]) => sessionId === e.sessionId && bookId === e.bookId)
  if (!late && e.candidateStatus === 'NOT_EVALUABLE') return null
  const evaluatedAt = late ? late[2] : `${e.evaluatedAt.slice(0, 10)}T09:00:00`
  return { evaluationId: 100_000 + e.id, modelVersion: JEV_MODEL, evaluatedAt }
}

function toAxis(type: CriterionType, e: MockEvaluation): EvaluationAxis {
  const normalizedScore = round2(Math.min(100, Math.max(0, (e.finalScore ?? BASE_WITHOUT_SCORE) + OFFSET[type])))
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

const BASIS: Record<CriterionType, (axis: EvaluationAxis) => string> = {
  DEMAND: () => '최근 3년 대출 0건, 마지막 대출일 없음',
  RARITY: (a) => `JEV 단계 ${a.selectedGrade ?? 0}, 신뢰도 ${(a.confidence ?? 0).toFixed(4)}`,
  DUPLICATION: () => '같은 청구기호의 도서 3권',
  CONTENT_VALIDITY: (a) => `JEV 단계 ${a.selectedGrade ?? 0}, 신뢰도 ${(a.confidence ?? 0).toFixed(4)}`,
  PHYSICAL_CONDITION: () => '오손 기록 없음',
}
/** 시험 값: 모든 평가축을 같은 가중치로 본다(기본 설정과 같다). */
const MOCK_WEIGHT = 1 / CRITERION_TYPES.length

function contributionOf(axis: EvaluationAxis): EvaluationContribution {
  const score = axis.normalizedScore
  return {
    criterionType: axis.criterionType,
    score,
    weight: MOCK_WEIGHT,
    contribution: score === null ? null : round2(score * MOCK_WEIGHT),
    basis: BASIS[axis.criterionType](axis),
  }
}

function notFound(code: string, message: string): ApiError {
  return new ApiError(404, { code, message, errors: [] })
}

const plain = (score: number) => score.toFixed(2)

function reasonOf(finalScore: number | null, candidate: boolean, profileVersion: string): string {
  if (finalScore === null) return `점수가 없는 평가축이 있어 종합 점수를 계산하지 않았습니다. (평가 설정 ${profileVersion})`
  return `종합 점수 ${plain(finalScore)}점으로 ${candidate ? '폐기 검토 후보입니다.' : '보존합니다.'} (평가 설정 ${profileVersion})`
}

export function getMockEvaluationDetail(data: MockData, sessionId: number, bookId: number): EvaluationDetailResponse {
  if (!data.sessions.some((s) => s.id === sessionId)) {
    throw notFound(ERROR_CODE.SCAN_SESSION_NOT_FOUND, '장서점검 회차를 찾을 수 없습니다.')
  }
  const evaluation = data.evaluations.find((e) => e.sessionId === sessionId && e.bookId === bookId)
  const book = data.books.find((b) => b.id === bookId)
  if (!evaluation || !book) {
    throw notFound(ERROR_CODE.EVALUATION_NOT_FOUND, '종합 평가 결과를 찾을 수 없습니다. 종합 평가를 먼저 실행해 주세요.')
  }
  const jev = jevOf(evaluation)
  const axes = CRITERION_TYPES.filter((type) => jev !== null || !JEV_AXES.includes(type)).map((type) =>
    toAxis(type, evaluation),
  )
  return {
    sessionId,
    book: {
      bookId: book.id,
      registrationNo: book.registrationNo,
      title: book.title,
      author: null,
      callNumber: book.callNumber,
      lifecycleStatus: book.lifecycleStatus,
      loanStatus: book.loanStatus,
      copyNumber: book.copyNumber,
      publishedYear: 2000 + (book.id % 20),
    },
    shelf: shelfInfo(data, book.currentShelfId),
    composite: {
      evaluationId: evaluation.id,
      finalScore: evaluation.finalScore,
      candidateStatus: evaluation.candidateStatus,
      profileVersion: evaluation.profileVersion,
      reason: reasonOf(evaluation.finalScore, evaluation.candidateStatus === 'DISPOSAL_REVIEW', evaluation.profileVersion),
      evaluatedAt: evaluation.evaluatedAt,
      threshold: evaluation.finalScore === null ? null : SEED_PROFILE.disposalThreshold,
    },
    jev,
    axes,
    // 점수가 있는 평가축만 종합 점수에 반영된 값으로 돌려준다(평가 불가 도서는 평가축이 비어 있다).
    contributions: evaluation.finalScore === null ? [] : axes.map(contributionOf),
    facts: { recentLoanYears: 3, recentLoanCount: 0, copyCount: 3 },
  }
}
