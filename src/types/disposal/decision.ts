// 폐기 검토 후보에 대한 사서의 조치 결과 조회 API의 DTO 타입.
// 필드명, nullable 여부는 Backend(DisposalDecisionResponse, Backend PR #36)를 따른다.
//   GET /api/disposal-decisions?decision=&zone=&page=&size=
//   PUT /api/evaluations/{evaluationId}/disposal-decision (사서, 서가 상세의 "조치 결과 저장"에서 사용)
// 조치: 폐기 대상으로 선정 / 유지 / 조치 보류.
import type { PageResponse } from '@/types/scan/api'
import type { ShelfInfo } from '@/types/scan/evaluation'

/** DISPOSE: 폐기 대상으로 선정(폐기 확정), KEEP: 유지(폐기 대상 제외), HOLD: 조치 보류(재검토) */
export type DisposalDecision = 'DISPOSE' | 'KEEP' | 'HOLD'

export const DISPOSAL_DECISIONS: readonly DisposalDecision[] = ['DISPOSE', 'KEEP', 'HOLD']

export interface DisposalDecisionResponse {
  decisionId: number
  /** 조치한 폐기 검토 후보가 나온 회차 */
  sessionId: number
  sessionName: string
  evaluationId: number
  bookId: number
  title: string
  registrationNo: string
  callNumber: string
  /** 조치할 때의 종합 점수(0~100) */
  finalScore: number | null
  decision: DisposalDecision
  memo: string | null
  decidedBy: number
  /** LocalDateTime */
  decidedAt: string
  /** 도서의 현재 서가. 서가가 지정되지 않았으면 null */
  shelf: ShelfInfo | null
}

/** 생략한 조건은 전체다. zone은 회차의 자료실이다. page는 0부터, size는 1~100으로 보정된다. 최근 조치 순이다. */
export interface DisposalDecisionListParams {
  decision?: DisposalDecision
  zone?: string
  page?: number
  size?: number
}

export type DisposalDecisionPage = PageResponse<DisposalDecisionResponse>

/** PUT /api/evaluations/{evaluationId}/disposal-decision 요청. memo는 선택(최대 500자)이며 공백이면 비운다. */
export interface DisposalDecisionRequest {
  decision: DisposalDecision
  memo?: string | null
}

export const DISPOSAL_MEMO_MAX_LENGTH = 500
