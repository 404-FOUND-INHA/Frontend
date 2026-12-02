// 오배치 조치(1차 사서 조치) API의 타입. 필드명, 타입, nullable 여부는 Backend 코드(origin/main d705dad)의
// MisplacementDecisionRequest·Response를 따른다.
import type { ObservationAnalysisStatus, ObservationStatusReason } from './analysis'
import type { ReviewFinalStatus } from './review'

/** Frontend가 저장하는 조치는 RELOCATED뿐이다. 나머지는 받은 기록을 보여 줄 때만 쓴다. */
export type MisplacementAction = 'RELOCATED' | 'FALSE_DETECTION' | 'HOLD'

/** 조치가 유효한 이동 완료가 아닌 이유 */
export type MisplacementInvalidReason =
  | 'REVIEW_CHANGED'
  | 'REVIEW_CANCELED'
  | 'NOT_MISPLACED'
  | 'BOOK_CHANGED'
  | 'EXPECTED_SHELF_CHANGED'
  | 'NOT_RELOCATED'

export interface ShelfRef {
  shelfId: number
  shelfCode: string
}

/** 관측 한 건의 오배치 조치. 도서 정보는 조치한 도서의 것이다. */
export interface MisplacementDecision {
  decisionId: number
  sessionId: number
  observationId: number
  bookId: number
  title: string
  registrationNo: string
  callNumber: string | null
  decision: MisplacementAction
  memo: string | null
  /** 도서를 발견한 서가 */
  detectedShelf: ShelfRef | null
  /** 조치할 때의 정상 배치 서가 */
  expectedShelf: ShelfRef | null
  /** 조회 시점의 도서 마지막 확인 서가. 확정 전에는 이전 점검 기준이다. */
  currentShelf: ShelfRef | null
  decidedBy: number
  decidedByName: string | null
  decidedAt: string
  analysisStatus: ObservationAnalysisStatus
  statusReason: ObservationStatusReason | null
  reviewFinalStatus: ReviewFinalStatus | null
  /** 유효한 이동 완료인가. 참일 때만 정상으로 표시한다. */
  effective: boolean
  invalidReason: MisplacementInvalidReason | null
  invalidatedAt: string | null
}

/** PUT .../observations/{observationId}/misplacement-decision */
export interface MisplacementDecisionRequest {
  decision: 'RELOCATED'
  /** 최대 500자. 공백뿐이면 비운다. */
  memo?: string | null
}

export const MISPLACEMENT_MEMO_MAX_LENGTH = 500
