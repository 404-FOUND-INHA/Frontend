import { queryOptions, useQuery } from '@tanstack/react-query'
import { getDisposalCandidates } from '@/api/scanResults'
import type { EvaluationItem } from '@/types/scan/evaluation'
import { fetchAllPages, MAX_PAGE_SIZE } from './fetchAllPages'
import { isRequestableId, scanKeys } from './queryKeys'
import { uniqueBy } from './uniqueBy'

/**
 * 회차의 폐기 검토 후보 전체. 서가별 후보 목록에는 등록번호가 없어 이 목록에서 찾는다.
 * 모은 수가 전체 건수와 다르면 일부만 담은 결과를 쓰지 않고 실패시킨다.
 */
async function fetchAllDisposalCandidates(sessionId: number): Promise<EvaluationItem[]> {
  const { content, totalElements } = await fetchAllPages(
    async (page) => (await getDisposalCandidates(sessionId, { page, size: MAX_PAGE_SIZE })).page,
  )
  const items = uniqueBy(content, (item) => item.evaluationId)
  if (items.length !== totalElements) throw new Error('폐기 검토 후보를 빠짐없이 가져오지 못했습니다')
  return items
}

export const allDisposalCandidatesQueryOptions = (sessionId: number) =>
  queryOptions({
    queryKey: scanKeys.allDisposalCandidateItems(sessionId),
    queryFn: () => fetchAllDisposalCandidates(sessionId),
    enabled: isRequestableId(sessionId),
  })

/** 조회하지 않아야 하면 NaN을 넘긴다. */
export function useAllDisposalCandidates(sessionId: number) {
  return useQuery(allDisposalCandidatesQueryOptions(sessionId))
}
