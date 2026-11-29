import { queryOptions, useQuery } from '@tanstack/react-query'
import { getShelf } from '@/api/shelves'
import { isRequestableId, scanKeys } from './queryKeys'

export const shelfQueryOptions = (shelfId: number) =>
  queryOptions({
    queryKey: scanKeys.shelf(shelfId),
    queryFn: () => getShelf(shelfId),
    enabled: isRequestableId(shelfId),
  })

/** 서가 하나. 서가 주소로 들어와 자료실을 알아야 할 때 쓴다. */
export function useShelf(shelfId: number) {
  return useQuery(shelfQueryOptions(shelfId))
}
