import { queryOptions, useQuery } from '@tanstack/react-query'
import { getScanReviews } from '@/api/scanReviews'
import type { ReviewItem } from '@/types/scan/review'
import { fetchAllPages, MAX_PAGE_SIZE } from './fetchAllPages'
import { isRequestableId, scanKeys } from './queryKeys'
import { uniqueBy } from './uniqueBy'

/**
 * 회차의 검토 대상 전체와 각 검토 결과. 서가별 표시 상태를 정하려면 모든 페이지가 필요하다.
 * 모은 수가 전체 건수와 다르면 일부만 반영한 결과를 쓰지 않고 실패시킨다.
 */
async function fetchAllScanReviews(sessionId: number): Promise<ReviewItem[]> {
  const { content, totalElements } = await fetchAllPages(
    async (page) => (await getScanReviews(sessionId, { page, size: MAX_PAGE_SIZE })).items,
  )
  const items = uniqueBy(content, (item) => item.observationId)
  if (items.length !== totalElements) throw new Error('검토 결과를 빠짐없이 가져오지 못했습니다')
  return items
}

export const allScanReviewsQueryOptions = (sessionId: number) =>
  queryOptions({
    queryKey: scanKeys.allReviews(sessionId),
    queryFn: () => fetchAllScanReviews(sessionId),
    enabled: isRequestableId(sessionId),
  })

/** 조회하지 않아야 하면 NaN을 넘긴다. 검토를 저장·취소하면 scanKeys.sessionReviews로 갱신한다. */
export function useAllScanReviews(sessionId: number) {
  return useQuery(allScanReviewsQueryOptions(sessionId))
}
