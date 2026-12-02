import { misplacementTargets } from '@/mocks/scan/misplacements'
import type { ScanStore } from '@/mocks/scan/store'
import type { MockData } from '@/mocks/scan/types'

// 회차 확정의 전제(모든 오배치의 이동 완료)를 만든다. 정상 배치 서가가 없는 도서의 오배치는 만들 수 없어 남는다.

/**
 * 확정을 시험할 수 있는 시드. 정상 배치 서가가 없는 도서의 오배치는 이동 완료로 만들 수 없어 확정이 막히므로, 그
 * 도서에 발견 서가가 아닌 정상 배치 서가를 둔다.
 */
export function finalizableSeed(data: MockData): MockData {
  for (const { observationId, bookId } of data.sessions.flatMap((s) => misplacementTargets(data, s.id))) {
    const book = data.books.find((b) => b.id === bookId)!
    if (!book || book.expectedShelfId !== null) continue
    const observation = data.observations.find((o) => o.id === observationId)!
    // 원래 있던 서가를 정상 배치 서가로 두어 다른 도서 원장의 값은 달라지지 않게 한다.
    book.expectedShelfId =
      book.currentShelfId !== null && book.currentShelfId !== observation.shelfId
        ? book.currentShelfId
        : data.shelves.find((s) => s.id !== observation.shelfId && s.active)!.id
    // 자동 분석이 이 도서를 고른 근거가 남아 있으면 판정 규칙과 어긋나므로, 자동 매칭에 실패한 관측으로 둔다.
    if (observation.statusReason === 'NO_EXPECTED_SHELF') {
      Object.assign(observation, { statusReason: 'NO_MATCH', bookId: null, matchConfidence: null, candidates: [] })
    }
  }
  return data
}

export function relocateAll(store: ScanStore, sessionId: number): void {
  const data = store.snapshot()
  // 검토를 마친 REVIEW 회차만 대상이다. 그 밖의 회차는 확정 시험이 거절을 확인한다.
  if (data.sessions.find((s) => s.id === sessionId)?.status !== 'REVIEW') return
  if (store.getActionSummary(sessionId).review.remaining > 0) return
  for (const { observationId, bookId, relocatedTo } of misplacementTargets(data, sessionId)) {
    if (relocatedTo !== null || data.books.find((b) => b.id === bookId)?.expectedShelfId == null) continue
    store.saveMisplacementDecision(sessionId, observationId, { decision: 'RELOCATED' })
  }
}
