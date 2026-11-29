// 폐기 검토 후보에 대한 사서의 조치 결과 조회 API의 DTO 타입.
// Backend에는 아직 이 API가 없다. Frontend가 먼저 정한 Mock 계약이며, Backend 구현 시 함께 맞춘다.
//   GET /api/disposal-decisions?decision=&zone=&page=&size=
// 조치는 서가 상세의 "조치 결과(사서 권한)"에서 저장한다: 폐기 대상으로 선정 / 유지 / 조치 보류.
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
