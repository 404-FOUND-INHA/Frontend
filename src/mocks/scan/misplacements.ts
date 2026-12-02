import type { MisplacementDecision, MisplacementInvalidReason, ShelfRef } from '@/types/scan/misplacement'
import type { MockData, MockMisplacementDecision, MockObservation } from './types'

// 오배치 조치의 판정과 응답 (Backend MisplacementValidity, MisplacementDecisionResponse). 조치는 기록만 하고 도서는
// 바꾸지 않는다. 유효 여부는 저장하지 않고 조회할 때 지금의 데이터와 비교해 계산한다.

/** 관측의 지금 오배치 대상 도서. 오배치가 아니면 null */
export function misplacedBookId(data: MockData, observation: MockObservation): number | null {
  if (observation.analysisStatus === 'MISPLACED') return observation.bookId
  if (observation.analysisStatus !== 'REVIEW_REQUIRED') return null
  const review = data.reviews.find((r) => r.observationId === observation.id)
  return review?.finalStatus === 'MISPLACED' ? review.finalBookId : null
}

function invalidReason(
  data: MockData,
  d: MockMisplacementDecision,
  observation: MockObservation,
): MisplacementInvalidReason | null {
  if (d.invalidatedReason) return d.invalidatedReason
  const target = misplacedBookId(data, observation)
  if (target === null) return 'NOT_MISPLACED'
  if (target !== d.bookId) return 'BOOK_CHANGED'
  const expected = data.books.find((b) => b.id === d.bookId)?.expectedShelfId ?? null
  if (expected === null || expected !== d.expectedShelfId) return 'EXPECTED_SHELF_CHANGED'
  return d.decision === 'RELOCATED' ? null : 'NOT_RELOCATED'
}

export function misplacementResponse(data: MockData, d: MockMisplacementDecision): MisplacementDecision {
  const observation = data.observations.find((o) => o.id === d.observationId)
  const book = data.books.find((b) => b.id === d.bookId)
  if (!observation || !book) throw new Error(`Mock 데이터에 없는 조치 대상입니다: ${d.id}`)
  const shelf = (shelfId: number | null): ShelfRef | null => {
    const found = data.shelves.find((s) => s.id === shelfId)
    return found ? { shelfId: found.id, shelfCode: found.shelfCode } : null
  }
  const reason = invalidReason(data, d, observation)
  return {
    decisionId: d.id,
    sessionId: d.sessionId,
    observationId: d.observationId,
    bookId: book.id,
    title: book.title,
    registrationNo: book.registrationNo,
    callNumber: book.callNumber,
    decision: d.decision,
    memo: d.memo,
    detectedShelf: shelf(d.detectedShelfId),
    expectedShelf: shelf(d.expectedShelfId),
    currentShelf: shelf(book.currentShelfId),
    decidedBy: d.decidedBy,
    decidedByName: data.users.find((u) => u.id === d.decidedBy)?.name ?? null,
    decidedAt: d.decidedAt,
    analysisStatus: observation.analysisStatus,
    statusReason: observation.statusReason,
    reviewFinalStatus: data.reviews.find((r) => r.observationId === observation.id)?.finalStatus ?? null,
    effective: reason === null,
    invalidReason: reason,
    invalidatedAt: d.invalidatedAt,
  }
}

/** 회차의 조치. 발견 서가 코드, 관측 ID 순이다. */
export function listMisplacements(data: MockData, sessionId: number, shelfId?: number): MisplacementDecision[] {
  return (data.misplacementDecisions ?? [])
    .filter((d) => d.sessionId === sessionId && (shelfId === undefined || d.detectedShelfId === shelfId))
    .map((d) => misplacementResponse(data, d))
    .sort(
      (a, b) =>
        (a.detectedShelf?.shelfCode ?? '').localeCompare(b.detectedShelf?.shelfCode ?? '') ||
        a.observationId - b.observationId,
    )
}

/** 회차의 오배치 관측과 대상 도서, 유효한 이동 완료 여부 (Backend MisplacementTargetRepository) */
export function misplacementTargets(data: MockData, sessionId: number) {
  return data.observations.flatMap((observation) => {
    if (observation.sessionId !== sessionId) return []
    const bookId = misplacedBookId(data, observation)
    if (bookId === null) return []
    const decision = data.misplacementDecisions?.find((d) => d.observationId === observation.id)
    const relocated = decision !== undefined && invalidReason(data, decision, observation) === null
    return [{ observationId: observation.id, bookId, relocatedTo: relocated ? decision.expectedShelfId : null }]
  })
}

/** 검토가 바뀌거나 취소된 관측의 조치를 무효로 표시한다. 이미 무효면 처음 표시를 유지한다. */
export function invalidateMisplacement(
  data: MockData,
  observationId: number,
  invalidatedReason: 'REVIEW_CHANGED' | 'REVIEW_CANCELED',
  invalidatedAt: string,
): void {
  data.misplacementDecisions = data.misplacementDecisions?.map((d) =>
    d.observationId === observationId && d.invalidatedAt === null ? { ...d, invalidatedAt, invalidatedReason } : d,
  )
}
