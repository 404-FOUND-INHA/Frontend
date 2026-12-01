import { ApiError, ERROR_CODE } from '@/api/ApiError'
import type { MockData } from '@/mocks/scan/types'
import type { EvaluationDetailResponse } from '@/types/evaluation/detail'
import { shelfInfo } from './decisionStore'

// 도서 평가 상세(GET /api/scan-sessions/{sessionId}/books/{bookId}/evaluation)의 Mock.
// 종합 결과만 시드에서 읽는다. Mock은 평가축별 점수를 갖고 있지 않아 axes와 jev는 비운다.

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
    },
    shelf: shelfInfo(data, book.currentShelfId),
    composite: {
      evaluationId: evaluation.id,
      finalScore: evaluation.finalScore,
      candidateStatus: evaluation.candidateStatus,
      profileVersion: evaluation.profileVersion,
      reason: reasonOf(evaluation.finalScore, evaluation.candidateStatus === 'DISPOSAL_REVIEW', evaluation.profileVersion),
      evaluatedAt: evaluation.evaluatedAt,
    },
    jev: null,
    axes: [],
  }
}
