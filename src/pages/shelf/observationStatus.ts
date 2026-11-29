import type { AnalysisCounts, ObservationAnalysisStatus } from '@/types/scan/analysis'
import type { ReviewItem } from '@/types/scan/review'

// 서가 화면의 표시 상태(순수 함수). 저장된 자동 분석 결과는 바꾸지 않고 사서 검토 결과를 겹쳐 계산한다.
// 사서 검토 대상은 자동 분석이 REVIEW_REQUIRED인 관측뿐이므로 정상·오배치 판정은 그대로 최종 상태다.
// 식별 불가와 제외는 집계에만 쓰는 내부 검토 결과이며 화면에 상태로 표시하지 않는다. 정상으로도 세지 않는다.

/**
 * REVIEW_REQUIRED: 아직 검토하지 않았다. UNIDENTIFIED: 사서가 식별 불가로 마쳤다. EXCLUDED: 점검 결과에서 제외했다.
 * UNCONFIRMED: 검토 대상인데 검토 결과를 확인하지 못했다.
 */
export type DisplayStatus = ObservationAnalysisStatus | 'UNIDENTIFIED' | 'EXCLUDED' | 'UNCONFIRMED'

/**
 * item은 이 관측의 검토 목록 항목이고, 받지 못했으면 undefined다.
 * 확정한 회차에는 미검토 관측이 없으므로, 검토 기록이 없는 항목은 확정 전에 받은 값이라 결과를 모르는 것이다.
 */
export function displayStatusOf(
  analysisStatus: ObservationAnalysisStatus,
  item: ReviewItem | undefined,
  finalized: boolean,
): DisplayStatus {
  if (analysisStatus !== 'REVIEW_REQUIRED') return analysisStatus
  if (!item) return 'UNCONFIRMED'
  if (item.review) return item.review.finalStatus
  return finalized ? 'UNCONFIRMED' : 'REVIEW_REQUIRED'
}

/** 한 서가의 표시 상태별 관측 건수. total = normal + misplaced + reviewRequired + unidentified + unconfirmed */
export interface ShelfStatusCounts {
  /** 점검 결과에 포함하는 관측. 제외한 관측은 담지 않는다. */
  total: number
  normal: number
  misplaced: number
  reviewRequired: number
  unidentified: number
  unconfirmed: number
  excluded: number
}

/** 서가의 자동 분석 건수에 그 서가의 검토 목록 항목을 겹친다. 항목을 받지 못한 검토 대상은 미확인이다. */
export function shelfStatusCounts(
  analysis: AnalysisCounts,
  items: readonly ReviewItem[],
  finalized: boolean,
): ShelfStatusCounts {
  // 검토 대상보다 항목이 많으면 두 조회의 시점이 어긋난 것이라 어느 항목도 쓰지 않는다.
  const known =
    items.length > analysis.reviewRequired
      ? []
      : items.map((item) => displayStatusOf('REVIEW_REQUIRED', item, finalized))
  const count = (status: DisplayStatus) => known.filter((value) => value === status).length
  const excluded = count('EXCLUDED')
  return {
    total: analysis.total - excluded,
    normal: analysis.normal + count('NORMAL'),
    misplaced: analysis.misplaced + count('MISPLACED'),
    reviewRequired: count('REVIEW_REQUIRED'),
    unidentified: count('UNIDENTIFIED'),
    unconfirmed: analysis.reviewRequired - known.length + count('UNCONFIRMED'),
    excluded,
  }
}
