// 소재불명 후보 조회 API(GET /api/scan-sessions/{sessionId}/missing-candidates)의 DTO 타입.
// 필드명, 타입, nullable 여부는 Backend 코드(origin/main)의 MissingCandidateResponse와 MissingCandidateStatus를 따른다.
// 목록은 PageResponse이며 연속 미발견 횟수 내림차순, 후보 ID 오름차순이다.
import type { BookBrief } from './review'
import type { BookLifecycleStatus } from './analysis'

/**
 * 현장 확인 상태. 후보는 PENDING(확인 전)으로 생성되고, 확인 결과를 기록하면 나머지 값이 된다.
 * FOUND(찾음)와 RESOLVED(종결)는 연속 미발견 횟수를 이어 가지 않는다.
 */
export type MissingCandidateStatus = 'PENDING' | 'FOUND' | 'NOT_FOUND' | 'LOST_CANDIDATE' | 'RESOLVED'

/**
 * 후보의 도서. 상태와 현재 서가는 지금 원장의 값이다. 사서가 「찾음」으로 기록하면 현재 서가가 정상 배치 서가로 바뀌고,
 * 소재불명(MISSING)이던 도서는 정상(NORMAL)이 된다. (Backend PR #48)
 */
export interface MissingCandidateBook extends BookBrief {
  lifecycleStatus: BookLifecycleStatus
  currentShelfId: number | null
  currentShelfCode: string | null
}

export interface MissingCandidateResponse {
  candidateId: number
  book: MissingCandidateBook
  /** 후보를 만든 시점의 정상 배치 서가 */
  expectedShelfId: number | null
  expectedShelfCode: string | null
  /** 같은 서가를 연이어 점검하는 동안 발견하지 못한 횟수 (1 이상) */
  consecutiveMissingCount: number
  status: MissingCandidateStatus
  /** 확인 기록. PENDING이면 모두 null이고, 메모는 확인한 뒤에도 없을 수 있다. */
  reviewedBy: number | null
  /** 확인한 사용자의 이름. 확인 기록이 없거나 사용자를 찾을 수 없으면 null */
  reviewedByName: string | null
  reviewedAt: string | null
  note: string | null
  /** 회차 확정 시각 */
  createdAt: string
}

/** 쿼리 파라미터. status를 생략하면 전체, page는 0부터이고 size는 1~100으로 보정된다. */
export interface MissingCandidateListParams {
  status?: MissingCandidateStatus
  page?: number
  size?: number
}

/**
 * PUT /api/missing-candidates/{candidateId}/review. PENDING은 기록할 수 없고, 다시 기록하면 덮어쓴다.
 * FOUND(찾아서 정상 배치)는 사서만 기록할 수 있고, 처음 FOUND가 될 때 도서의 서가와 상태도 함께 바꾼다.
 */
export interface MissingCandidateReviewRequest {
  status: Exclude<MissingCandidateStatus, 'PENDING'>
  /** 최대 1000자. 생략하거나 공백뿐이면 이전 메모도 지워진다. */
  note?: string | null
}
