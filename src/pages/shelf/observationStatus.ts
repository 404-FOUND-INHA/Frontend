import type { AnalysisCounts, ObservationAnalysisStatus } from '@/types/scan/analysis'
import type { ReviewItem } from '@/types/scan/review'
import type { MisplacedActionRecord } from './actions/misplaced/misplacedActionApi'
import { findMovedRecord } from './actions/misplaced/misplacedRecords'

// 서가 화면의 표시 상태(순수 함수). 저장된 자동 분석 결과는 바꾸지 않고 사서 검토 결과를 겹쳐 계산한다.
// 사서 검토 대상은 자동 분석이 REVIEW_REQUIRED인 관측뿐이므로 정상·오배치 판정은 그대로 최종 상태다.
// 식별 불가와 제외는 집계에만 쓰는 내부 검토 결과이며 화면에 상태로 표시하지 않는다. 정상으로도 세지 않는다.
// 이동 조치를 마친 오배치는 정상으로 센다. 홈과 장서점검 기록의 회차 집계는 자동 분석 값이라 여기를 쓰지 않는다.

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

/**
 * 서가의 조치 기록 가운데 지금의 오배치에 해당하는 관측 수. 자동 판정의 기록은 그대로, 사서 확정의 기록은 같은 검토와
 * 도서의 오배치가 남아 있을 때만 센다.
 */
function movedCount(items: readonly ReviewItem[], moved: readonly MisplacedActionRecord[]): number {
  return moved.filter((record) => {
    if (record.reviewId === null) return true
    const review = items.find((item) => item.observationId === record.observationId)?.review
    return (
      review?.finalStatus === 'MISPLACED' &&
      findMovedRecord([record], {
        observationId: record.observationId,
        bookId: review.finalBook?.bookId,
        reviewId: review.reviewId,
      }) !== null
    )
  }).length
}

/**
 * 서가의 자동 분석 건수에 그 서가의 검토 목록 항목과 조치 기록(moved: 이 서가에서 발견한 것)을 겹친다. 항목을 받지
 * 못한 검토 대상은 미확인이다. 조치를 마친 오배치는 정상으로 센다. misplaced와 reviewRequired는 아직 조치하지 않은 것이다.
 */
export function shelfStatusCounts(
  analysis: AnalysisCounts,
  items: readonly ReviewItem[],
  finalized: boolean,
  moved: readonly MisplacedActionRecord[] = [],
): ShelfStatusCounts {
  // 검토 대상보다 항목이 많으면 두 조회의 시점이 어긋난 것이라 어느 항목도 쓰지 않는다.
  const known =
    items.length > analysis.reviewRequired
      ? []
      : items.map((item) => displayStatusOf('REVIEW_REQUIRED', item, finalized))
  const count = (status: DisplayStatus) => known.filter((value) => value === status).length
  const excluded = count('EXCLUDED')
  const misplaced = analysis.misplaced + count('MISPLACED')
  const resolved = Math.min(movedCount(known.length ? items : [], moved), misplaced)
  return {
    total: analysis.total - excluded,
    normal: analysis.normal + count('NORMAL') + resolved,
    misplaced: misplaced - resolved,
    reviewRequired: count('REVIEW_REQUIRED'),
    unidentified: count('UNIDENTIFIED'),
    unconfirmed: analysis.reviewRequired - known.length + count('UNCONFIRMED'),
    excluded,
  }
}
