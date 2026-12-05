import { ApiError, ERROR_CODE } from '@/api/ApiError'
import { SEED_SESSION_IDS } from '@/mocks/scan/seed'
import { SEED_LIBRARIAN } from '@/mocks/scan/seedReview'
import type { MockData } from '@/mocks/scan/types'
import {
  DISPOSAL_DECISIONS,
  type DisposalDecision,
  type DisposalDecisionListParams,
  DISPOSAL_MEMO_MAX_LENGTH,
  type DisposalDecisionPage,
  type DisposalDecisionRequest,
  type DisposalDecisionResponse,
} from '@/types/disposal/decision'
import type { ShelfInfo } from '@/types/scan/evaluation'

// 폐기 검토 후보에 대한 사서 조치의 메모리 저장소. 조회 규칙은 Backend GET /api/disposal-decisions 를 따른다.
// 조치 기록만 보관하고, 도서·회차·평가·서가 정보는 조회할 때마다 장서점검 저장소의 현재 데이터에서 읽는다.

const DEFAULT_PAGE_SIZE = 20
const MAX_PAGE_SIZE = 100

export interface StoredDecision {
  id: number
  sessionId: number
  bookId: number
  decision: DisposalDecision
  memo: string | null
  decidedBy: number
  decidedAt: string
}

/** 시드: 2026년 1학기 인문과학 회차(폐기 검토 후보 23권)의 일부를 조치했다. 나머지는 미조치다. */
export const SEED_DECISIONS: readonly StoredDecision[] = (
  [
    [269, 'DISPOSE', '내용 갱신본 소장, 대출 이력 없음', '2026-06-24T10:12:00'],
    [224, 'DISPOSE', null, '2026-06-24T10:20:00'],
    [239, 'DISPOSE', '표지 훼손 심함', '2026-06-25T14:05:00'],
    [259, 'DISPOSE', null, '2026-06-25T14:11:00'],
    [314, 'DISPOSE', '복본 3권 중 1권 폐기', '2026-06-26T09:40:00'],
    [289, 'DISPOSE', null, '2026-06-26T09:52:00'],
    [249, 'KEEP', '지역 자료로 보존', '2026-06-25T15:00:00'],
    [304, 'KEEP', null, '2026-06-26T10:05:00'],
    [219, 'HOLD', '오배치 확인 후 재검토', '2026-06-24T11:30:00'],
    [234, 'HOLD', null, '2026-06-26T10:30:00'],
  ] as const
).map(([bookId, decision, memo, decidedAt], i) => ({
  id: i + 1,
  sessionId: SEED_SESSION_IDS.COMPLETED_LATEST,
  bookId,
  decision,
  memo,
  decidedBy: SEED_LIBRARIAN.id,
  decidedAt,
}))

function invalidInput(field: string, reason: string): ApiError {
  return new ApiError(400, { code: ERROR_CODE.INVALID_INPUT, message: '잘못된 입력입니다.', errors: [{ field, reason }] })
}

export function shelfInfo(data: MockData, shelfId: number | null): ShelfInfo | null {
  const shelf = shelfId === null ? undefined : data.shelves.find((s) => s.id === shelfId)
  if (!shelf) return null
  return {
    shelfId: shelf.id,
    shelfCode: shelf.shelfCode,
    zone: shelf.zone,
    floorNo: shelf.floorNo,
    shelfNo: null,
    levelNo: null,
    mapX: shelf.mapX,
    mapY: shelf.mapY,
    mapZ: null,
  }
}

function toResponse(data: MockData, d: StoredDecision): DisposalDecisionResponse {
  const book = data.books.find((b) => b.id === d.bookId)
  const session = data.sessions.find((s) => s.id === d.sessionId)
  const evaluation = data.evaluations.find((e) => e.sessionId === d.sessionId && e.bookId === d.bookId)
  if (!book || !session || !evaluation) throw new Error(`조치 ${d.id}의 도서·회차·평가가 Mock 데이터에 없습니다`)
  return {
    decisionId: d.id,
    sessionId: session.id,
    sessionName: session.sessionName,
    evaluationId: evaluation.id,
    bookId: book.id,
    title: book.title,
    registrationNo: book.registrationNo,
    callNumber: book.callNumber,
    finalScore: evaluation.finalScore,
    decision: d.decision,
    memo: d.memo,
    decidedBy: d.decidedBy,
    decidedAt: d.decidedAt,
    shelf: shelfInfo(data, book.currentShelfId),
  }
}

export interface DisposalDecisionStore {
  byEvaluation(data: MockData): Map<number, DisposalDecision>
  list(data: MockData, params?: DisposalDecisionListParams): DisposalDecisionPage
  /**
   * 폐기 검토 후보(종합 평가)에 조치를 저장한다. 처음이면 만들고 있으면 바꾼다(Backend DisposalDecisionService.decide).
   * 평가가 없으면 404(EVAL_006), 후보가 아니면 409(DISPOSAL_001)이고 아무것도 바뀌지 않는다.
   */
  /** 이 회차에 저장된 조치가 있는가. 있으면 평가를 다시 실행할 수 없다. */
  hasDecisionFor(sessionId: number): boolean
  decide(
    data: MockData,
    evaluationId: number,
    request: DisposalDecisionRequest,
    userId: number,
    now: string,
  ): DisposalDecisionResponse
}

export function createDisposalDecisionStore(decisions: readonly StoredDecision[]): DisposalDecisionStore {
  const records = decisions.map((d) => ({ ...d }))
  return {
    byEvaluation(data) {
      return new Map(records.map((d) => [toResponse(data, d).evaluationId, d.decision]))
    },
    list(data, params = {}) {
      const { decision, zone } = params
      if (decision !== undefined && !DISPOSAL_DECISIONS.includes(decision)) throw invalidInput('decision', 'invalid value')
      // Backend(DisposalDecisionService)와 같이 page는 0 미만이면 0, size는 1~100으로 보정한다. 정수가 아니면 400(int 바인딩 실패).
      const requestedPage = params.page ?? 0
      if (!Number.isInteger(requestedPage)) throw invalidInput('page', 'must be an integer')
      const page = Math.max(requestedPage, 0)
      const requestedSize = params.size ?? DEFAULT_PAGE_SIZE
      if (!Number.isInteger(requestedSize)) throw invalidInput('size', 'must be an integer')
      const size = Math.min(Math.max(requestedSize, 1), MAX_PAGE_SIZE)
      const zoneFilter = zone?.trim() || undefined

      const filtered = records
        .filter((d) => decision === undefined || d.decision === decision)
        .filter((d) => zoneFilter === undefined || data.sessions.find((s) => s.id === d.sessionId)?.zone === zoneFilter)
        .sort((a, b) => b.decidedAt.localeCompare(a.decidedAt) || b.id - a.id)
      return {
        content: filtered.slice(page * size, page * size + size).map((d) => toResponse(data, d)),
        page,
        size,
        totalElements: filtered.length,
        totalPages: Math.ceil(filtered.length / size),
      }
    },
    hasDecisionFor(sessionId) {
      return records.some((d) => d.sessionId === sessionId)
    },
    decide(data, evaluationId, request, userId, now) {
      const evaluation = data.evaluations.find((e) => e.id === evaluationId)
      if (!evaluation) {
        throw new ApiError(404, {
          code: ERROR_CODE.EVALUATION_NOT_FOUND,
          message: '종합 평가 결과를 찾을 수 없습니다. 종합 평가를 먼저 실행해 주세요.',
          errors: [],
        })
      }
      if (!DISPOSAL_DECISIONS.includes(request.decision)) throw invalidInput('decision', 'invalid value')
      // 가치평가 실행 이력이 있는 회차는 평가가 완료돼야 한다. 실행 이력이 없는 회차(자동 평가 이전)는 그대로 허용한다.
      const runStatus = data.evaluationRunStates?.[evaluation.sessionId]
      if (runStatus !== undefined && runStatus !== 'COMPLETED') {
        throw new ApiError(409, {
          code: ERROR_CODE.DISPOSAL_EVALUATION_NOT_COMPLETED,
          message: '가치평가가 완료된 회차에서만 폐기 조치를 저장할 수 있습니다.',
          errors: [],
        })
      }
      if ((request.memo?.length ?? 0) > DISPOSAL_MEMO_MAX_LENGTH) throw invalidInput('memo', 'size must be at most 500')
      if (evaluation.candidateStatus !== 'DISPOSAL_REVIEW') {
        throw new ApiError(409, {
          code: ERROR_CODE.DISPOSAL_NOT_CANDIDATE,
          message: '폐기 검토 후보에만 조치를 저장할 수 있습니다.',
          errors: [],
        })
      }
      const memo = request.memo?.trim() || null
      const existing = records.find((d) => d.sessionId === evaluation.sessionId && d.bookId === evaluation.bookId)
      if (!existing) {
        const created: StoredDecision = {
          id: records.reduce((max, d) => Math.max(max, d.id), 0) + 1,
          sessionId: evaluation.sessionId,
          bookId: evaluation.bookId,
          decision: request.decision,
          memo,
          decidedBy: userId,
          decidedAt: now,
        }
        records.push(created)
        return toResponse(data, created)
      }
      // 같은 조치·메모면 그대로 둔다.
      if (existing.decision !== request.decision || existing.memo !== memo) {
        Object.assign(existing, { decision: request.decision, memo, decidedBy: userId, decidedAt: now })
      }
      return toResponse(data, existing)
    },
  }
}

let current: DisposalDecisionStore | null = null

export function getDisposalDecisionStore(): DisposalDecisionStore {
  current ??= createDisposalDecisionStore(SEED_DECISIONS)
  return current
}

/** 테스트용: 시드(또는 지정한 조치 기록)로 되돌린다. */
export function resetDisposalDecisionStore(decisions: readonly StoredDecision[] = SEED_DECISIONS): void {
  current = createDisposalDecisionStore(decisions)
}
