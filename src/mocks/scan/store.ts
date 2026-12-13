import { addMonitorDemo } from './monitorDemo'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import { SCAN_SESSION_HAS_DEPENDENT_RESULTS_CODE, SCAN_SESSION_NOT_DELETABLE_CODE } from '@/api/scanSessionCodes'
import type { BookCreateRequest, BookDetail, BookSummary } from '@/types/book'
import type { ConditionReportCreateRequest, ConditionReportResponse } from '@/types/conditionReport'
import type { ObservationDetailResponse, ScanAnalysisResponse, ShelfObservationsResponse } from '@/types/scan/analysis'
import type {
  FieldError,
  PageResponse,
  ProcessingStage,
  ScanRoomResponse,
  ScanSessionCreateRequest,
  ScanSessionListParams,
  ScanSessionResponse,
  ScanSessionStatus,
} from '@/types/scan/api'
import type {
  DisposalCandidateListParams,
  EvaluationListResponse,
  ShelfCandidatesResponse,
} from '@/types/scan/evaluation'
import type { EvaluationStatusResponse } from '@/types/scan/evaluationRun'
import type {
  MissingCandidateListParams,
  MissingCandidateResponse,
  MissingCandidateReviewRequest,
  MissingCandidateStatus,
} from '@/types/scan/missingCandidate'
import {
  MISPLACEMENT_MEMO_MAX_LENGTH,
  type MisplacementDecision,
  type MisplacementDecisionRequest,
} from '@/types/scan/misplacement'
import type {
  ActionSummary,
  FinalizeResponse,
  ReviewAction,
  ReviewListParams,
  ReviewListResponse,
  ReviewRequest,
  ReviewResult,
} from '@/types/scan/review'
import type { FloorChange, MapRoom, ShelfFloor, ShelfListParams, ShelfPlacement, ShelfResponse } from '@/types/scan/shelf'
import { isValidIsoDate } from '@/utils/calendarDate'
import { seoulDate, seoulDateTime, seoulDateTimeWithMillis } from '@/utils/seoulTime'
import { buildAnalysis, buildObservationDetail, buildShelfObservations } from './analysis'
import { buildDisposalCandidates, buildDisposalCandidatesByShelf } from './evaluations'
import { createRun, assertRetryable, runStatusOf, settleRuns, statusResponse, latestRun } from './evaluationRun'
import { applyFinalization, collectFindings, planFinalization } from './finalize'
import { buildMissingCandidatePage, restoreFoundBook, toResponse as missingResponse } from './missingCandidates'
import { buildReviewList, reviewResult, reviewSummaryOf } from './review'
import { createSeedData } from './seed'
import { addMapDemo } from './seedMapDemo'
import { SEED_LIBRARIAN } from './seedReview'
import {
  invalidateMisplacement,
  listMisplacements,
  misplacedBookId,
  misplacementResponse,
  misplacementTargets,
} from './misplacements'
import { buildShelf, buildShelves } from './shelves'
import type {
  MockBook,
  MockConditionReport,
  MockData,
  MockMisplacementDecision,
  MockReview,
  MockSession,
} from './types'

// 메모리 단일 원본. 목록·상세·자료실·서가·분석 결과·사서 검토·도서·평가 상세·오손 기록 응답은 모두 이 데이터에서 읽을 때 파생한다. 새로고침하면 시드로 초기화된다.
// Backend ScanSessionService, ObservationQueryService, ReviewService(조회), ScanFinalizationService,
// MissingCandidateService(조회), EvaluationQueryService(폐기 검토 후보), ShelfService(목록·단건)의 규칙을 따르되,
// 실제 DB·락·권한·감사 로그·검증 메시지까지 재현하지는 않는다.
//
// 모든 메서드는 동기 함수다. "중복 검사 → 저장"이 await 없이 한 번에 실행되므로,
// 데이터 접근 계층(api/scanSessions.ts)에서 요청이 동시에 들어와도 이벤트 루프 안에서 끼어들 수 없다.
// (Backend의 Advisory Lock에 해당하는 역할. 락 자체를 구현하지는 않는다.)

export const OPEN_STATUSES: readonly ScanSessionStatus[] = ['IN_PROGRESS', 'REVIEW']
const ALL_STATUSES: readonly ScanSessionStatus[] = ['IN_PROGRESS', 'REVIEW', 'COMPLETED']
const MISSING_CANDIDATE_STATUSES: readonly MissingCandidateStatus[] = [
  'PENDING',
  'FOUND',
  'NOT_FOUND',
  'LOST_CANDIDATE',
  'RESOLVED',
]

const DEFAULT_PAGE_SIZE = 20
const MAX_PAGE_SIZE = 100
const MAX_OFFSET = 2_147_483_647 // Java int 최댓값. 넘으면 Backend는 400으로 막는다.
const MIN_INT = -2_147_483_648 // Java int 최솟값
const MAX_SESSION_NAME_LENGTH = 100
const MAX_ZONE_LENGTH = 30
const MAX_REVIEW_COMMENT_LENGTH = 1000
const MAX_MISSING_NOTE_LENGTH = 1000
const MAX_CONDITION_NOTE_LENGTH = 2000
const MAX_IMAGE_URL_LENGTH = 500
/** Mock 도서의 등록·수정 시각. 도서 원장에는 시각이 없다. */
const MOCK_BOOK_RECORDED_AT = '2025-01-01T00:00:00'
const REVIEW_ACTIONS: readonly ReviewAction[] = ['IDENTIFY_BOOK', 'MARK_UNIDENTIFIED', 'EXCLUDE']
const CONDITION_TYPES = ['STAIN', 'TORN', 'WATER_DAMAGE', 'BINDING_DAMAGE'] as const
const CONDITION_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH'] as const

// ErrorCode 기본 메시지 (Backend ErrorCode)
const MESSAGE = {
  INVALID_INPUT: '잘못된 입력입니다.',
  SHELF_NOT_FOUND: '서가를 찾을 수 없습니다.',
  SCAN_SESSION_NOT_FOUND: '장서점검 회차를 찾을 수 없습니다.',
  SCAN_SESSION_ALREADY_OPEN: '해당 자료실에 완료되지 않은 점검 회차가 있습니다.',
  SCAN_NO_ACTIVE_SHELF: '점검할 수 있는 서가가 없는 자료실입니다.',
  SCAN_SHELF_NOT_IN_SESSION: '해당 회차의 점검 대상 서가가 아닙니다.',
  SCAN_OBSERVATION_NOT_FOUND: '해당 회차의 관측 도서를 찾을 수 없습니다.',
  SCAN_SESSION_NOT_FINALIZABLE: '확정할 수 있는 회차 상태가 아닙니다.',
  SCAN_SESSION_NOT_DELETABLE: '확정된 회차는 삭제할 수 없습니다.',
  BOOK_NOT_FOUND: '도서를 찾을 수 없습니다.',
  REVIEW_NOT_FOUND: '검토 기록을 찾을 수 없습니다.',
  REVIEW_SESSION_NOT_OPEN: '검토할 수 있는 회차 상태가 아닙니다.',
  REVIEW_NOT_REQUIRED: '사서 검토가 필요한 관측이 아닙니다.',
  REVIEW_BOOK_ALREADY_ASSIGNED: '같은 회차에서 이미 다른 관측에 확정된 도서입니다.',
  MISSING_CANDIDATE_NOT_FOUND: '소재불명 후보를 찾을 수 없습니다.',
  EVALUATION_NOT_FOUND: '종합 평가 결과를 찾을 수 없습니다. 종합 평가를 먼저 실행해 주세요.',
} as const

export interface ScanStore {
  getRooms(): ScanRoomResponse[]
  getSessions(params?: ScanSessionListParams): PageResponse<ScanSessionResponse>
  getSession(id: number): ScanSessionResponse
  createSession(request: ScanSessionCreateRequest): ScanSessionResponse
  /** 자동 분석 결과 요약과 서가별 현황. 회차 상태와 무관하게 조회할 수 있고 수신 전에는 빈 결과다. */
  getAnalysis(sessionId: number): ScanAnalysisResponse
  getShelfObservations(sessionId: number, shelfId: number): ShelfObservationsResponse
  getObservation(sessionId: number, observationId: number): ObservationDetailResponse
  /** 검토 대상 목록과 회차 전체의 검토 진행 현황. 회차 상태와 무관하게 조회할 수 있다. */
  getReviews(sessionId: number, params?: ReviewListParams): ReviewListResponse
  /** 회차의 소재불명 후보 한 페이지. 회차 상태와 무관하게 조회할 수 있고 확정 전에는 빈 목록이다. */
  getMissingCandidates(sessionId: number, params?: MissingCandidateListParams): PageResponse<MissingCandidateResponse>
  /** 회차의 평가 현황과 폐기 검토 후보 한 페이지. 회차 상태와 무관하며 평가 결과가 없으면 모두 0이다. */
  getDisposalCandidates(sessionId: number, params?: DisposalCandidateListParams): EvaluationListResponse
  /** 회차의 폐기 검토 후보를 조회 시점의 현재 서가로 묶은 전체 목록. */
  getDisposalCandidatesByShelf(sessionId: number): ShelfCandidatesResponse
  searchBooks(keyword: string, page: number, size: number): PageResponse<BookSummary>
  getBook(id: number): BookDetail
  registerBooks(books: BookCreateRequest[]): number
  listFloors(): ShelfFloor[]
  listMapRooms(): MapRoom[]
  registerFloor(zone: string, floorNo: number, changes?: FloorChange[]): ShelfFloor
  updateFloor(floor: ShelfFloor, zone: string, floorNo: number): ShelfFloor
  deleteFloor(floor: ShelfFloor): void
  saveFloor(floor: ShelfFloor, changes: FloorChange[], room?: Pick<ShelfFloor, 'zone' | 'floorNo'>): ShelfFloor
  createShelf(code: string, placement: ShelfPlacement): ShelfResponse
  placeShelf(id: number, placement: ShelfPlacement): ShelfResponse
  getShelves(params?: ShelfListParams): ShelfResponse[]
  getShelf(shelfId: number): ShelfResponse
  /** 검토를 마친 REVIEW 회차를 확정한다. 실패하면 아무것도 바뀌지 않는다. */
  /** 1차 사서 조치 현황과 확정 가능 여부 */
  getActionSummary(sessionId: number): ActionSummary
  finalizeSession(sessionId: number): FinalizeResponse
  /** 회차의 가치평가 상태. 확정하면 자동으로 시작하고, 시간이 지나면 진행한다. 실행 이력이 없으면 NOT_STARTED다. */
  getEvaluationStatus(sessionId: number): EvaluationStatusResponse
  /** 실패·일부 실패한 평가를 다시 실행하거나, 실행 이력이 없는 확정 회차를 처음 평가한다. */
  retryEvaluation(sessionId: number, hasDisposalDecision: boolean): EvaluationStatusResponse
  /** 확정 전 회차와 그 점검 기록을 삭제한다. 실패하면 아무것도 바뀌지 않는다. 도서·서가는 남는다. */
  deleteSession(sessionId: number): void
  /** 검토를 저장하거나 덮어쓴다. REVIEW 회차의 REVIEW_REQUIRED 관측만 가능하다. */
  saveReview(sessionId: number, observationId: number, request: ReviewRequest): ReviewResult
  deleteReview(sessionId: number, observationId: number): void
  getMisplacementDecisions(sessionId: number, shelfId?: number): MisplacementDecision[]
  /** 조치하지 않았으면 null */
  getMisplacementDecision(sessionId: number, observationId: number): MisplacementDecision | null
  saveMisplacementDecision(
    sessionId: number,
    observationId: number,
    request: MisplacementDecisionRequest,
  ): MisplacementDecision
  /** 소재불명 후보의 확인 결과를 덮어쓴다. 회차 상태 제한은 없다. 처음 「찾음」이 되면 도서를 정상 배치 서가에 둔 것으로 바꾼다. */
  recordMissingCandidate(candidateId: number, request: MissingCandidateReviewRequest): MissingCandidateResponse
  getConditionReports(bookId: number): ConditionReportResponse[]
  /** 같은 내용을 다시 보내면 기록이 하나 더 생긴다. 도서의 상태는 바꾸지 않는다. */
  createConditionReport(bookId: number, request: ConditionReportCreateRequest): ConditionReportResponse
  /** 현재 저장소 내용의 복사본 (테스트·디버깅용) */
  snapshot(): MockData
}

export interface ScanStoreOptions {
  /** 현재 시각(epoch ms). 테스트에서 고정 시계를 주입한다. */
  now?: () => number
}

function fail(status: number, code: string, message: string, errors: FieldError[] = []): ApiError {
  return new ApiError(status, { code, message, errors })
}

function invalidInput(errors: FieldError[] = [], message: string = MESSAGE.INVALID_INPUT): ApiError {
  return fail(400, ERROR_CODE.INVALID_INPUT, message, errors)
}

/** Backend의 int 파라미터에 바인딩할 수 있는 값인가 */
function isJavaInt(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_INT && value <= MAX_OFFSET
}

/** 검토·후보·평가 조회의 page, size. 생략하면 기본값이고, int가 아니면 400이다. */
function requirePageParams(params: { page?: number; size?: number }): { page: number; size: number } {
  const requested = { page: params.page ?? 0, size: params.size ?? DEFAULT_PAGE_SIZE }
  if (!isJavaInt(requested.page) || !isJavaInt(requested.size)) throw invalidInput()
  return requested
}

/** 범위를 벗어난 page, size는 보정하고, 건너뛸 건수가 int를 넘으면 400이다. Backend처럼 회차 확인 뒤에 부른다. */
function clampPage(requested: { page: number; size: number }): { page: number; size: number } {
  const page = Math.max(requested.page, 0)
  const size = Math.min(Math.max(requested.size, 1), MAX_PAGE_SIZE)
  if (page * size > MAX_OFFSET) throw invalidInput([], 'page 값이 너무 큽니다.')
  return { page, size }
}

function processingStageOf(status: ScanSessionStatus): ProcessingStage {
  return status === 'IN_PROGRESS' ? 'VISION_WAITING' : 'ANALYSIS_DONE'
}

function validateRequiredText(field: string, value: unknown, maxLength: number): FieldError | null {
  // Bean Validation @NotBlank @Size. reason 문구는 Spring 기본 문구를 흉내 낸 것이며 계약이 아니다.
  if (typeof value !== 'string' || value.trim() === '') return { field, reason: 'must not be blank' }
  if (value.length > maxLength) return { field, reason: `size must be between 0 and ${maxLength}` }
  return null
}

export function createScanStore(initial: MockData, options: ScanStoreOptions = {}): ScanStore {
  const now = options.now ?? Date.now
  const data = structuredClone(initial)
  const floors: ShelfFloor[] = []
  let nextFloorId = 1
  function requireFloor(floor: ShelfFloor) {
    const stored = floors.find((f) => f.id === floor.id)
    if (!stored) throw fail(404, 'FLOOR_002', '등록된 자료실을 찾을 수 없습니다.')
    if (stored.revision !== floor.revision) throw fail(409, 'COMMON_006', '자료실 정보가 변경되었습니다.')
    return stored
  }
  function ensureFloor(zone: string, floorNo: number) {
    const existing = floors.find((f) => f.zone === zone && f.floorNo === floorNo)
    if (existing) return existing
    const floor = { id: nextFloorId++, zone, floorNo, revision: 0 }
    floors.push(floor)
    return floor
  }
  for (const shelf of data.shelves) {
    if (shelf.zone && shelf.floorNo !== null) ensureFloor(shelf.zone, shelf.floorNo)
  }
  let nextSessionId = data.sessions.reduce((max, s) => Math.max(max, s.id), 0) + 1
  let nextReviewId = data.reviews.reduce((max, r) => Math.max(max, r.id), 0) + 1
  let nextReportId = (data.conditionReports ?? []).reduce((max, r) => Math.max(max, r.id), 0) + 1

  const openZones = () =>
    new Set(
      data.sessions
        .filter((s) => OPEN_STATUSES.includes(s.status) && s.zone !== null)
        .map((s) => s.zone as string),
    )

  const activeShelvesOf = (zone: string) =>
    data.shelves.filter((shelf) => shelf.active && shelf.zone === zone).sort((a, b) => a.id - b.id)

  /** 회차에 등록된 서가 층의 최솟값. 층 정보가 없으면 null (Backend findMinFloorsBySessionIds) */
  function floorsBySession(sessionIds: number[]): Map<number, number | null> {
    const wanted = new Set(sessionIds)
    const shelvesById = new Map(data.shelves.map((shelf) => [shelf.id, shelf]))
    const floors = new Map<number, number | null>()
    for (const link of data.sessionShelves) {
      if (!wanted.has(link.sessionId)) continue
      const floor = shelvesById.get(link.shelfId)?.floorNo ?? null
      const current = floors.get(link.sessionId) ?? null
      floors.set(link.sessionId, floor === null ? current : current === null ? floor : Math.min(current, floor))
    }
    return floors
  }

  function toResponse(session: MockSession, floorNo: number | null): ScanSessionResponse {
    return {
      id: session.id,
      sessionName: session.sessionName,
      status: session.status,
      processingStage: processingStageOf(session.status),
      zone: session.zone,
      floorNo,
      plannedStartDate: session.plannedStartDate,
      startedAt: session.startedAt,
      finalizedAt: session.finalizedAt,
      createdAt: session.createdAt,
    }
  }

  function shelfRef(id: number | null) {
    const shelf = data.shelves.find((s) => s.id === id)
    return shelf ? { id: shelf.id, shelfCode: shelf.shelfCode } : null
  }

  function bookSummary(book: MockBook): BookSummary {
    return {
      id: book.id, title: book.title, registrationNo: book.registrationNo, callNumberRaw: book.callNumber,
      currentShelf: shelfRef(book.currentShelfId), author: book.author ?? null, publisher: book.publisher ?? null,
      publishedYear: book.publishedYear ?? null, isbn: book.isbn ?? null,
      lifecycleStatus: book.lifecycleStatus, loanStatus: book.loanStatus,
    }
  }

  function requireSession(sessionId: number): MockSession {
    const session = data.sessions.find((s) => s.id === sessionId)
    if (!session) {
      throw fail(404, ERROR_CODE.SCAN_SESSION_NOT_FOUND, MESSAGE.SCAN_SESSION_NOT_FOUND)
    }
    return session
  }

  /**
   * 분석 결과와 검토 조회용. 모든 ID 파라미터를 먼저 검사해 안전한 정수가 아니면 400이고, 그다음 회차 존재를 확인한다.
   * 서가·관측 확인은 그 뒤다. Backend의 ID는 Java Long이라 2^53 - 1을 넘어도 Long 범위 안이면 404지만,
   * JavaScript number로는 그런 ID를 정확히 구분할 수 없어 Mock은 400으로 거부한다.
   * 0과 음수는 Backend처럼 존재하지 않는 ID(404)다.
   */
  function requireQueryTarget(sessionId: number, ...otherIds: number[]): MockSession {
    if (![sessionId, ...otherIds].every(Number.isSafeInteger)) throw invalidInput()
    return requireSession(sessionId)
  }

  function requireBook(bookId: number) {
    if (!Number.isSafeInteger(bookId)) throw invalidInput()
    const book = data.books.find((b) => b.id === bookId)
    if (!book) throw fail(404, ERROR_CODE.BOOK_NOT_FOUND, MESSAGE.BOOK_NOT_FOUND)
    return book
  }

  /** 회차의 관측. 검사 순서: ID(400) → 회차(404) → 관측(SCAN_008) */
  function requireObservation(sessionId: number, observationId: number) {
    requireQueryTarget(sessionId, observationId)
    const observation = data.observations.find((o) => o.id === observationId && o.sessionId === sessionId)
    if (!observation) {
      throw fail(404, ERROR_CODE.SCAN_OBSERVATION_NOT_FOUND, MESSAGE.SCAN_OBSERVATION_NOT_FOUND)
    }
    return observation
  }

  /** 검토를 바꿀 수 있는 회차와 그 회차의 관측. 검사 순서: ID(400) → 회차(404) → 상태(REVIEW_002) → 관측(SCAN_008) */
  function requireReviewTarget(sessionId: number, observationId: number) {
    const session = requireQueryTarget(sessionId, observationId)
    if (session.status !== 'REVIEW') {
      throw fail(409, ERROR_CODE.REVIEW_SESSION_NOT_OPEN, MESSAGE.REVIEW_SESSION_NOT_OPEN)
    }
    const observation = data.observations.find((o) => o.id === observationId && o.sessionId === sessionId)
    if (!observation) {
      throw fail(404, ERROR_CODE.SCAN_OBSERVATION_NOT_FOUND, MESSAGE.SCAN_OBSERVATION_NOT_FOUND)
    }
    return observation
  }

  /** 선택 입력 문자열의 길이 확인. 없으면 null */
  function optionalText(value: unknown, maxLength: number): string | null {
    if (value === undefined || value === null) return null
    if (typeof value !== 'string' || value.length > maxLength) throw invalidInput()
    return value
  }

  const userName = (userId: number) => data.users.find((u) => u.id === userId)?.name ?? null

  function toReport(report: MockConditionReport): ConditionReportResponse {
    const { sessionId, ...rest } = report
    return { ...rest, scanSessionId: sessionId, reporterName: userName(report.reporterId) }
  }

  return {
    saveReview(sessionId, observationId, request) {
      // 본문 검증이 회차 확인보다 먼저다.
      if (!REVIEW_ACTIONS.includes(request.action)) throw invalidInput()
      const comment = optionalText(request.comment, MAX_REVIEW_COMMENT_LENGTH)?.trim() || null
      const identify = request.action === 'IDENTIFY_BOOK'
      const finalBookId = request.finalBookId ?? null
      if (identify && finalBookId === null) throw invalidInput([], '도서를 확정하려면 finalBookId 가 필요합니다.')
      if (!identify && finalBookId !== null) {
        throw invalidInput([], '도서를 확정하는 조치가 아니면 finalBookId 를 보낼 수 없습니다.')
      }
      const observation = requireReviewTarget(sessionId, observationId)
      if (observation.analysisStatus !== 'REVIEW_REQUIRED') {
        throw fail(409, ERROR_CODE.REVIEW_NOT_REQUIRED, MESSAGE.REVIEW_NOT_REQUIRED)
      }
      let finalStatus: MockReview['finalStatus'] = request.action === 'EXCLUDE' ? 'EXCLUDED' : 'UNIDENTIFIED'
      if (identify) {
        const book = requireBook(finalBookId as number)
        const others = data.observations.filter((o) => o.sessionId === sessionId && o.id !== observationId)
        const taken = others.some(
          (o) =>
            (o.analysisStatus !== 'REVIEW_REQUIRED' && o.bookId === book.id) ||
            data.reviews.some((r) => r.observationId === o.id && r.finalBookId === book.id),
        )
        if (taken) {
          throw fail(409, ERROR_CODE.REVIEW_BOOK_ALREADY_ASSIGNED, MESSAGE.REVIEW_BOOK_ALREADY_ASSIGNED)
        }
        // 예상 서가와 관측 서가가 같을 때만 정상이고, 다르거나 예상 서가가 없으면 오배치다.
        finalStatus = book.expectedShelfId === observation.shelfId ? 'NORMAL' : 'MISPLACED'
      }
      const existing = data.reviews.find((r) => r.observationId === observationId)
      const review: MockReview = {
        id: existing?.id ?? nextReviewId++,
        observationId,
        action: request.action,
        finalStatus,
        finalBookId,
        reviewerId: SEED_LIBRARIAN.id,
        comment,
        reviewedAt: seoulDateTime(now()),
      }
      data.reviews = [...data.reviews.filter((r) => r.observationId !== observationId), review]
      // 도서나 최종 상태가 바뀌면 앞선 판정을 근거로 한 오배치 조치는 무효다.
      if (existing && (existing.finalBookId !== review.finalBookId || existing.finalStatus !== review.finalStatus)) {
        invalidateMisplacement(data, observationId, 'REVIEW_CHANGED', review.reviewedAt)
      }
      return reviewResult(data, review)
    },

    deleteReview(sessionId, observationId) {
      requireReviewTarget(sessionId, observationId)
      if (!data.reviews.some((r) => r.observationId === observationId)) {
        throw fail(404, ERROR_CODE.REVIEW_NOT_FOUND, MESSAGE.REVIEW_NOT_FOUND)
      }
      data.reviews = data.reviews.filter((r) => r.observationId !== observationId)
      invalidateMisplacement(data, observationId, 'REVIEW_CANCELED', seoulDateTime(now()))
    },

    getMisplacementDecisions(sessionId, shelfId) {
      requireQueryTarget(sessionId)
      return listMisplacements(data, sessionId, shelfId)
    },

    getMisplacementDecision(sessionId, observationId) {
      requireObservation(sessionId, observationId)
      const found = data.misplacementDecisions?.find((d) => d.observationId === observationId)
      return found ? misplacementResponse(data, found) : null
    },

    saveMisplacementDecision(sessionId, observationId, request) {
      if (request.decision !== 'RELOCATED') throw invalidInput()
      const memo = optionalText(request.memo, MISPLACEMENT_MEMO_MAX_LENGTH)?.trim() || null
      const observation = requireObservation(sessionId, observationId)
      if (requireQueryTarget(sessionId).status !== 'REVIEW') {
        throw fail(409, ERROR_CODE.MISPLACEMENT_SESSION_NOT_OPEN, '검토 중(REVIEW)인 회차에서만 오배치 조치를 저장할 수 있습니다.')
      }
      const bookId = misplacedBookId(data, observation)
      if (bookId === null) {
        throw fail(409, ERROR_CODE.MISPLACEMENT_NOT_TARGET, '오배치로 판정된 관측에만 조치를 저장할 수 있습니다.')
      }
      const { expectedShelfId } = requireBook(bookId)
      if (expectedShelfId === null) {
        throw fail(
          409,
          ERROR_CODE.MISPLACEMENT_NO_EXPECTED_SHELF,
          '정상 배치 서가가 지정되지 않은 도서라 이동 완료로 저장할 수 없습니다.',
        )
      }
      const all = data.misplacementDecisions ?? []
      const existing = all.find((d) => d.observationId === observationId)
      const same =
        existing !== undefined &&
        existing.invalidatedAt === null &&
        existing.bookId === bookId &&
        existing.memo === memo &&
        existing.expectedShelfId === expectedShelfId
      const saved: MockMisplacementDecision = same
        ? existing
        : {
            id: existing?.id ?? all.reduce((max, d) => Math.max(max, d.id), 0) + 1,
            observationId,
            sessionId,
            bookId,
            detectedShelfId: observation.shelfId,
            decision: request.decision,
            memo,
            expectedShelfId,
            decidedBy: SEED_LIBRARIAN.id,
            decidedAt: seoulDateTime(now()),
            invalidatedAt: null,
            invalidatedReason: null,
          }
      data.misplacementDecisions = [...all.filter((d) => d.observationId !== observationId), saved]
      return misplacementResponse(data, saved)
    },

    recordMissingCandidate(candidateId, request) {
      if (!Number.isSafeInteger(candidateId)) throw invalidInput()
      if (!MISSING_CANDIDATE_STATUSES.includes(request.status)) throw invalidInput()
      const note = optionalText(request.note, MAX_MISSING_NOTE_LENGTH)?.trim() || null
      if ((request.status as MissingCandidateStatus) === 'PENDING') {
        throw invalidInput([], '확인 결과로 PENDING 을 기록할 수 없습니다.')
      }
      const candidate = data.missingCandidates.find((c) => c.id === candidateId)
      if (!candidate) {
        throw fail(404, ERROR_CODE.MISSING_CANDIDATE_NOT_FOUND, MESSAGE.MISSING_CANDIDATE_NOT_FOUND)
      }
      // 처음 「찾음」이 될 때만 도서를 바꾼다. 막히면 후보도 저장하지 않는다.
      if (request.status === 'FOUND' && candidate.status !== 'FOUND') restoreFoundBook(data, candidate)
      const recorded = {
        ...candidate,
        status: request.status,
        note,
        reviewedBy: SEED_LIBRARIAN.id,
        reviewedAt: seoulDateTime(now()),
      }
      data.missingCandidates = data.missingCandidates.map((c) => (c.id === candidateId ? recorded : c))
      return missingResponse(data, recorded)
    },

    getConditionReports(bookId) {
      requireBook(bookId)
      return (data.conditionReports ?? [])
        .filter((r) => r.bookId === bookId)
        .sort((a, b) => b.reportedAt.localeCompare(a.reportedAt) || b.id - a.id)
        .map(toReport)
    },

    createConditionReport(bookId, request) {
      if (!CONDITION_TYPES.includes(request.conditionType) || !CONDITION_SEVERITIES.includes(request.severity)) {
        throw invalidInput()
      }
      const note = optionalText(request.note, MAX_CONDITION_NOTE_LENGTH)
      const imageUrl = optionalText(request.imageUrl, MAX_IMAGE_URL_LENGTH)
      if (imageUrl !== null && !/^https?:\/\/\S+$/.test(imageUrl)) throw invalidInput()
      requireBook(bookId)
      const sessionId = request.scanSessionId ?? null
      if (sessionId !== null) requireQueryTarget(sessionId)
      const report: MockConditionReport = {
        id: nextReportId++,
        bookId,
        sessionId,
        reporterId: SEED_LIBRARIAN.id,
        conditionType: request.conditionType,
        severity: request.severity,
        note,
        imageUrl,
        reportedAt: seoulDateTimeWithMillis(now()),
      }
      data.conditionReports = [...(data.conditionReports ?? []), report]
      return toReport(report)
    },

    getRooms() {
      const open = openZones()
      const byZone = new Map<string, { floorNo: number | null; shelfCount: number }>()
      for (const shelf of data.shelves) {
        // 활성 서가가 있고 zone이 비어 있지 않은 자료실만 (Backend summarizeActiveZones)
        if (!shelf.active || shelf.zone === null || shelf.zone.trim() === '') continue
        const entry = byZone.get(shelf.zone) ?? { floorNo: null, shelfCount: 0 }
        entry.shelfCount += 1
        if (shelf.floorNo !== null) {
          entry.floorNo = entry.floorNo === null ? shelf.floorNo : Math.min(entry.floorNo, shelf.floorNo)
        }
        byZone.set(shelf.zone, entry)
      }
      return [...byZone.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)) // DB collation과 완전히 같지는 않다 (한계)
        .map(([zone, { floorNo, shelfCount }]) => ({ zone, floorNo, shelfCount, hasOpenSession: open.has(zone) }))
    },

    getSessions(params = {}) {
      const statuses = params.status ?? []
      if (statuses.some((status) => !ALL_STATUSES.includes(status))) throw invalidInput()
      if (
        (params.page !== undefined && !Number.isInteger(params.page)) ||
        (params.size !== undefined && !Number.isInteger(params.size))
      ) {
        throw invalidInput()
      }
      const page = Math.max(params.page ?? 0, 0)
      const size = Math.min(Math.max(params.size ?? DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE)
      if (page * size > MAX_OFFSET) throw invalidInput() // Backend는 "page 값이 너무 큽니다." 메시지를 쓴다

      const filtered = data.sessions
        .filter((s) => statuses.length === 0 || statuses.includes(s.status))
        .sort((a, b) => (a.createdAt === b.createdAt ? b.id - a.id : a.createdAt < b.createdAt ? 1 : -1))
      const pageItems = filtered.slice(page * size, page * size + size)
      const floors = floorsBySession(pageItems.map((s) => s.id))
      return {
        content: pageItems.map((s) => toResponse(s, floors.get(s.id) ?? null)),
        page,
        size,
        totalElements: filtered.length,
        totalPages: Math.ceil(filtered.length / size),
      }
    },

    getSession(id) {
      if (!Number.isInteger(id)) throw invalidInput()
      const session = requireSession(id)
      return toResponse(session, floorsBySession([id]).get(id) ?? null)
    },

    getAnalysis(sessionId) {
      const { id, status } = requireQueryTarget(sessionId)
      return buildAnalysis(data, { id, status, processingStage: processingStageOf(status) })
    },

    getShelfObservations(sessionId, shelfId) {
      requireQueryTarget(sessionId, shelfId)
      const link = data.sessionShelves.find((ss) => ss.sessionId === sessionId && ss.shelfId === shelfId)
      if (!link) {
        throw fail(404, ERROR_CODE.SCAN_SHELF_NOT_IN_SESSION, MESSAGE.SCAN_SHELF_NOT_IN_SESSION)
      }
      return buildShelfObservations(data, link)
    },

    getObservation(sessionId, observationId) {
      requireQueryTarget(sessionId, observationId)
      const observation = data.observations.find((o) => o.id === observationId && o.sessionId === sessionId)
      if (!observation) {
        throw fail(404, ERROR_CODE.SCAN_OBSERVATION_NOT_FOUND, MESSAGE.SCAN_OBSERVATION_NOT_FOUND)
      }
      return buildObservationDetail(data, observation)
    },

    getReviews(sessionId, params = {}) {
      const { shelfId, reviewed } = params
      // 파라미터 형식 오류(400)는 회차 확인보다 먼저다.
      const requested = requirePageParams(params)
      if (reviewed !== undefined && typeof reviewed !== 'boolean') throw invalidInput()
      // shelfId는 회차의 대상 서가인지 확인하지 않는다. 대상이 아니면 빈 목록이다.
      requireQueryTarget(sessionId, ...(shelfId === undefined ? [] : [shelfId]))
      return buildReviewList(data, sessionId, { shelfId, reviewed, ...clampPage(requested) })
    },

    getMissingCandidates(sessionId, params = {}) {
      const { status } = params
      const requested = requirePageParams(params)
      if (status !== undefined && !MISSING_CANDIDATE_STATUSES.includes(status)) throw invalidInput()
      requireQueryTarget(sessionId)
      return buildMissingCandidatePage(data, sessionId, { status, ...clampPage(requested) })
    },

    getDisposalCandidates(sessionId, params = {}) {
      const requested = requirePageParams(params)
      requireQueryTarget(sessionId)
      settleRuns(data, now())
      return buildDisposalCandidates(data, sessionId, clampPage(requested))
    },

    getDisposalCandidatesByShelf(sessionId) {
      requireQueryTarget(sessionId)
      settleRuns(data, now())
      return buildDisposalCandidatesByShelf(data, sessionId)
    },

    searchBooks(keyword, page, size) {
      const term = keyword.trim().toLowerCase()
      const matches = data.books
        .filter((b) => [b.title, b.registrationNo, b.callNumber, b.author, b.isbn].some((v) => v?.toLowerCase().includes(term)))
        .sort((a, b) => a.title.localeCompare(b.title, 'ko') || a.id - b.id)
      return {
        content: matches.slice(page * size, (page + 1) * size).map(bookSummary),
        page, size, totalElements: matches.length, totalPages: Math.ceil(matches.length / size),
      }
    },

    getBook(id) {
      const book = requireBook(id)
      const [classificationNo, bookSymbol = ''] = book.callNumber.split(' ')
      return {
        ...bookSummary(book),
        expectedShelf: shelfRef(book.expectedShelfId),
        edition: null,
        classificationNo: book.classificationNo ?? classificationNo,
        bookSymbol: book.bookSymbol ?? bookSymbol,
        copyNumber: book.copyNumber,
        lastLoanDate: null,
        totalLoanCount: 0,
        bookWidthCm: book.widthCm,
        importedAt: null,
        createdAt: book.createdAt ?? MOCK_BOOK_RECORDED_AT,
        updatedAt: book.createdAt ?? MOCK_BOOK_RECORDED_AT,
      }
    },

    registerBooks(books) {
      if (!books.length) throw invalidInput()
      const knownNumbers = new Set(data.books.map((book) => book.registrationNo))
      let id = data.books.reduce((max, book) => Math.max(max, book.id), 0)
      const additions = books.map((book): MockBook => {
        if (knownNumbers.has(book.registrationNo)) throw fail(409, 'BOOK_002', `이미 등록된 등록번호입니다 (${book.registrationNo}).`)
        knownNumbers.add(book.registrationNo)
        for (const shelfId of [book.currentShelfId, book.expectedShelfId]) {
          if (shelfId !== undefined && !shelfRef(shelfId)) throw fail(404, ERROR_CODE.SHELF_NOT_FOUND, MESSAGE.SHELF_NOT_FOUND)
        }
        return {
          ...book, id: ++id, callNumber: book.callNumberRaw, copyNumber: null, widthCm: null,
          currentShelfId: book.currentShelfId ?? null, expectedShelfId: book.expectedShelfId ?? null,
          lifecycleStatus: 'NORMAL', loanStatus: 'AVAILABLE', createdAt: seoulDateTime(now()),
        }
      })
      data.books = data.books.concat(additions)
      return additions.length
    },

    listFloors() {
      return structuredClone(floors).sort((a, b) => a.zone.localeCompare(b.zone, 'ko') || a.floorNo - b.floorNo)
    },
    listMapRooms() {
      const rooms = new Map<string, MapRoom>()
      function add(zone: string, floorNo: number | null, id: number | null) {
        const key = JSON.stringify([zone, floorNo])
        if (!rooms.has(key)) rooms.set(key, { id, zone, floorNo, latestSessionId: null, shelfSessions: {} })
        return rooms.get(key)!
      }
      for (const f of floors) add(f.zone, f.floorNo, f.id)
      const byShelf = new Map(data.shelves.filter((s) => s.zone?.trim()).map((s) => [s.id, add(s.zone!, s.floorNo, null)]))
      const sessions = new Map(data.sessions.map((s) => [s.id, s]))
      const date = (id: number | null) => {
        const session = sessions.get(id ?? -1)
        return session?.finalizedAt ?? session?.startedAt ?? session?.createdAt ?? ''
      }
      const compare = (a: number | null, b: number | null) => date(b).localeCompare(date(a)) || (b ?? -1) - (a ?? -1)
      for (const { shelfId, sessionId, scanStatus } of data.sessionShelves) {
        const room = byShelf.get(shelfId)
        if (!room || scanStatus !== 'RESULT_RECEIVED' || sessions.get(sessionId)?.zone !== room.zone) continue
        const byShelfId = room.shelfSessions!
        if (compare(sessionId, byShelfId[shelfId] ?? null) < 0) byShelfId[shelfId] = sessionId
        if (compare(sessionId, room.latestSessionId) < 0) room.latestSessionId = sessionId
      }
      return [...rooms.values()].sort((a, b) => compare(a.latestSessionId, b.latestSessionId) ||
        a.zone.localeCompare(b.zone, 'ko') || (a.floorNo ?? Infinity) - (b.floorNo ?? Infinity))
    },
    registerFloor(zone, floorNo, changes = []) {
      if (floors.some((f) => f.zone === zone && f.floorNo === floorNo)) {
        throw fail(409, 'FLOOR_001', '같은 층에 같은 이름의 자료실이 이미 있습니다.')
      }
      if (changes.some((change) => change.id !== null)) throw invalidInput()
      const floor = ensureFloor(zone, floorNo)
      try {
        return changes.length ? this.saveFloor(floor, changes) : { ...floor }
      } catch (error) {
        floors.splice(floors.indexOf(floor), 1)
        throw error
      }
    },
    updateFloor(floor, zone, floorNo) {
      const stored = requireFloor(floor)
      if (floors.some((f) => f.id !== floor.id && f.zone === zone && f.floorNo === floorNo)) {
        throw fail(409, 'FLOOR_001', '같은 층에 같은 이름의 자료실이 이미 있습니다.')
      }
      for (const shelf of data.shelves) {
        if (shelf.zone === stored.zone && shelf.floorNo === stored.floorNo) Object.assign(shelf, { zone, floorNo })
      }
      Object.assign(stored, { zone, floorNo, revision: stored.revision + 1 })
      return { ...stored }
    },
    deleteFloor(floor) {
      const stored = requireFloor(floor)
      for (const shelf of data.shelves) {
        if (shelf.zone === stored.zone && shelf.floorNo === stored.floorNo) {
          Object.assign(shelf, { zone: null, floorNo: null, mapX: null, mapY: null })
        }
      }
      floors.splice(floors.indexOf(stored), 1)
    },
    saveFloor(floor, changes, room = floor) {
      const stored = requireFloor(floor)
      const codes = new Set<string>()
      for (const change of changes) {
        const code = change.shelfCode.trim()
        const existing = data.shelves.find((s) => s.shelfCode === code)
        if (!code || codes.has(code) || change.placement.zone !== room.zone || change.placement.floorNo !== room.floorNo) throw invalidInput()
        codes.add(code)
        if (change.id === null && existing) throw fail(409, 'SHELF_003', '이미 등록된 서가 코드입니다.')
        if (change.id !== null && (!existing || existing.id !== change.id || existing.zone !== stored.zone || existing.floorNo !== stored.floorNo)) throw invalidInput()
      }
      if (room.zone !== stored.zone || room.floorNo !== stored.floorNo) {
        this.updateFloor(floor, room.zone, room.floorNo)
      } else {
        stored.revision++
      }
      for (const change of changes) {
        if (change.id === null) this.createShelf(change.shelfCode.trim(), change.placement)
        else this.placeShelf(change.id, change.placement)
      }
      return { ...stored }
    },
    createShelf(code, placement) {
      if (data.shelves.some((s) => s.shelfCode === code)) {
        throw fail(409, 'SHELF_003', '이미 등록된 서가 코드입니다.')
      }
      const id = data.shelves.reduce((max, s) => Math.max(max, s.id), 0) + 1
      ensureFloor(placement.zone, placement.floorNo)
      data.shelves.push({ id, shelfCode: code, active: true, displayOrder: null, ...placement })
      return buildShelf(data, id)!
    },

    placeShelf(id, placement) {
      const shelf = data.shelves.find((s) => s.id === id)
      if (!shelf) throw fail(404, ERROR_CODE.SHELF_NOT_FOUND, MESSAGE.SHELF_NOT_FOUND)
      ensureFloor(placement.zone, placement.floorNo)
      Object.assign(shelf, placement)
      return buildShelf(data, id)!
    },

    getShelves(params = {}) {
      if (params.includeInactive !== undefined && typeof params.includeInactive !== 'boolean') throw invalidInput()
      return buildShelves(data, params)
    },

    getShelf(shelfId) {
      if (!Number.isSafeInteger(shelfId)) throw invalidInput()
      const shelf = buildShelf(data, shelfId)
      if (!shelf) throw fail(404, ERROR_CODE.SHELF_NOT_FOUND, MESSAGE.SHELF_NOT_FOUND)
      return shelf
    },

    createSession(request) {
      // 1) 요청 본문 파싱: 잘못된 날짜 형식은 검증 오류보다 먼저 400(errors 없음)이 된다.
      const planned = request.plannedStartDate
      if (planned !== undefined && planned !== null && (typeof planned !== 'string' || !isValidIsoDate(planned))) {
        throw invalidInput()
      }
      // 2) Bean Validation
      const fieldErrors = [
        validateRequiredText('sessionName', request.sessionName, MAX_SESSION_NAME_LENGTH),
        validateRequiredText('zone', request.zone, MAX_ZONE_LENGTH),
      ].filter((error): error is FieldError => error !== null)
      if (fieldErrors.length > 0) throw invalidInput(fieldErrors)

      // 3) 서비스 규칙: 예정일 → 미완료 회차 → 활성 서가
      const currentMs = now()
      if (planned && planned < seoulDate(currentMs)) {
        throw fail(400, ERROR_CODE.INVALID_INPUT, '점검 예정일은 오늘 이후여야 합니다.')
      }
      if (openZones().has(request.zone)) {
        throw fail(409, ERROR_CODE.SCAN_SESSION_ALREADY_OPEN, MESSAGE.SCAN_SESSION_ALREADY_OPEN)
      }
      const shelves = activeShelvesOf(request.zone)
      if (shelves.length === 0) {
        throw fail(400, ERROR_CODE.SCAN_NO_ACTIVE_SHELF, MESSAGE.SCAN_NO_ACTIVE_SHELF)
      }

      // 4) 저장: 회차와 대상 서가를 함께 등록한다. (검증을 모두 통과한 뒤에만 데이터를 바꾼다)
      // Mock 정책: startedAt과 createdAt을 같은 시각으로 만든다. 실제 Backend는 두 값이 같다고 보장하지 않는다.
      const createdAt = seoulDateTime(currentMs)
      const session: MockSession = {
        id: nextSessionId++,
        sessionName: request.sessionName,
        status: 'IN_PROGRESS',
        zone: request.zone,
        plannedStartDate: planned ?? null,
        startedAt: createdAt,
        finalizedAt: null,
        finalizedBy: null,
        createdAt,
      }
      data.sessions.push(session)
      for (const shelf of shelves) {
        data.sessionShelves.push({ sessionId: session.id, shelfId: shelf.id, scanStatus: 'WAITING' })
      }
      return toResponse(session, floorsBySession([session.id]).get(session.id) ?? null)
    },

    getActionSummary(sessionId) {
      const { status } = requireQueryTarget(sessionId)
      const { totalRequired, reviewed, remaining } = reviewSummaryOf(data, sessionId)
      const targets = misplacementTargets(data, sessionId)
      const relocated = targets.filter((t) => t.relocatedTo !== null).length
      const misplaced = { total: targets.length, relocated, remaining: targets.length - relocated }
      return {
        sessionId,
        status,
        review: { total: totalRequired, reviewed, remaining },
        misplaced,
        finalizable: status === 'REVIEW' && remaining === 0 && misplaced.remaining === 0,
      }
    },

    finalizeSession(sessionId) {
      // 검사 순서: ID(400) → 회차(404) → 상태(SCAN_009) → 미처리 검토(SCAN_010) → 오배치 이동 미완료(SCAN_013)
      // 서가의 수신 여부는 따로 검사하지 않는다. REVIEW 회차는 모든 대상 서가가 수신 상태다.
      const session = requireQueryTarget(sessionId)
      if (session.status !== 'REVIEW') {
        throw fail(409, ERROR_CODE.SCAN_SESSION_NOT_FINALIZABLE, MESSAGE.SCAN_SESSION_NOT_FINALIZABLE)
      }
      const { remaining } = reviewSummaryOf(data, sessionId)
      if (remaining > 0) {
        throw fail(409, ERROR_CODE.SCAN_REVIEW_INCOMPLETE, `검토가 끝나지 않은 관측이 ${remaining}건 있어 확정할 수 없습니다.`)
      }
      const unrelocated = misplacementTargets(data, sessionId).filter((t) => t.relocatedTo === null).length
      if (unrelocated > 0) {
        throw fail(
          409,
          ERROR_CODE.SCAN_MISPLACEMENT_INCOMPLETE,
          `정상 배치 서가로 이동 완료되지 않은 오배치 도서가 ${unrelocated}건 있어 확정할 수 없습니다.`,
        )
      }
      // 같은 초에 기록된 시각과 전후를 가리려면 밀리초가 필요하다.
      const plan = planFinalization(data, session, { now: seoulDateTimeWithMillis(now()), userId: SEED_LIBRARIAN.id })
      // 평가 대상은 확정으로 도서 정보가 바뀌기 전의 발견 확정 도서다. 평가는 확정과 함께 자동으로 시작한다.
      const targets = [...collectFindings(data, sessionId).keys()]
      applyFinalization(data, plan)
      data.evaluationRuns = [...(data.evaluationRuns ?? []), createRun(data, sessionId, targets, now())]
      return plan.response
    },

    getEvaluationStatus(sessionId) {
      const session = requireQueryTarget(sessionId)
      settleRuns(data, now())
      return statusResponse(data, sessionId, session.status, now())
    },

    retryEvaluation(sessionId, hasDisposalDecision) {
      const session = requireQueryTarget(sessionId)
      settleRuns(data, now())
      assertRetryable(data, session, now(), hasDisposalDecision)
      const previous = latestRun(data, sessionId)
      // 실행 이력이 없는 확정 회차는 지금 확정된 도서를 처음 평가한다.
      const targets = previous?.targets ?? [...collectFindings(data, sessionId).keys()]
      data.evaluationRuns = [...(data.evaluationRuns ?? []), createRun(data, sessionId, targets, now(), previous)]
      return statusResponse(data, sessionId, session.status, now())
    },

    deleteSession(sessionId) {
      // Backend ScanSessionDeleteService: 회차(404) → 상태(SCAN_011) → 있어서는 안 되는 결과(SCAN_012) → 삭제
      const session = requireQueryTarget(sessionId)
      if (session.status === 'COMPLETED') {
        throw fail(409, SCAN_SESSION_NOT_DELETABLE_CODE, MESSAGE.SCAN_SESSION_NOT_DELETABLE)
      }
      const missing = data.missingCandidates.filter((c) => c.sessionId === sessionId).length
      const evaluations = data.evaluations.filter((e) => e.sessionId === sessionId).length
      if (missing > 0 || evaluations > 0) {
        throw fail(
          409,
          SCAN_SESSION_HAS_DEPENDENT_RESULTS_CODE,
          `소재불명 후보 ${missing}건, 평가 결과 ${evaluations}건이 있어 삭제할 수 없습니다.`,
        )
      }
      const observationIds = new Set(data.observations.filter((o) => o.sessionId === sessionId).map((o) => o.id))
      data.reviews = data.reviews.filter((r) => !observationIds.has(r.observationId))
      data.misplacementDecisions = data.misplacementDecisions?.filter((d) => d.sessionId !== sessionId)
      data.observations = data.observations.filter((o) => o.sessionId !== sessionId)
      data.sessionShelves = data.sessionShelves.filter((link) => link.sessionId !== sessionId)
      data.sessions = data.sessions.filter((s) => s.id !== sessionId)
      // 오손 기록은 남고 회차 연결만 해제한다.
      data.conditionReports = data.conditionReports?.map((r) =>
        r.sessionId === sessionId ? { ...r, sessionId: null } : r,
      )
    },

    snapshot() {
      settleRuns(data, now())
      const copy = structuredClone(data)
      const states: Record<number, EvaluationStatusResponse['status']> = {}
      for (const run of data.evaluationRuns ?? []) states[run.sessionId] = runStatusOf(data, run.sessionId, now())
      copy.evaluationRunStates = states
      return copy
    },
  }
}

// 앱 전체가 공유하는 Mock 저장소. 모듈이 처음 쓰일 때 시드로 만들어지고, 새로고침하면 초기화된다.
let current: ScanStore | null = null

export function getScanStore(): ScanStore {
  if (!current) {
    const demo = import.meta.env.MODE === 'development'
    const data = createSeedData({ identifyAll: true, relocateCompleted: true, trendDemo: demo })
    if (demo) {
      addMapDemo(data)
      addMonitorDemo(data)
    }
    current = createScanStore(data)
  }
  return current
}

/** 저장소를 시드(또는 지정한 데이터)로 되돌린다. 테스트에서 매번 깨끗한 상태로 시작할 때 사용한다. */
export function resetScanStore(options: ScanStoreOptions & { data?: MockData } = {}): void {
  current = createScanStore(options.data ?? createSeedData(), { now: options.now })
}
