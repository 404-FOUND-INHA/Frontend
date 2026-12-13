import type { DisposalDecisionResponse } from '@/types/disposal/decision'
import type { ObservationItem } from './analysis'

export type ShelfDecision = Pick<DisposalDecisionResponse, 'bookId' | 'decision'>

export interface ShelfObservationSummary {
  normalBookIds: (number | null)[]
  exceptions: Pick<ObservationItem, 'observationId' | 'analysisStatus' | 'bookId'>[]
}

/** GET /api/scan-sessions/{sessionId}/shelf-status. 서가 키는 현재 위치가 아닌 관측 위치다. */
export interface ShelfStatusResponse {
  sessionId: number
  decisions: ShelfDecision[]
  shelves: Record<number, ShelfObservationSummary>
}

/** 상세 관측도 배치도와 같은 입력으로 집계한다. 같은 책을 여러 번 관측한 경우도 유지한다. */
export function summarizeObservations(items: readonly ObservationItem[]): ShelfObservationSummary {
  const result: ShelfObservationSummary = { normalBookIds: [], exceptions: [] }
  for (const { analysisStatus, observationId, matchedBook } of items) {
    const bookId = matchedBook?.bookId ?? null
    if (analysisStatus === 'NORMAL') result.normalBookIds.push(bookId)
    else result.exceptions.push({ observationId, analysisStatus, bookId })
  }
  return result
}
