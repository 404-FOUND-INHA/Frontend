import { infiniteQueryOptions, queryOptions, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { getBook, searchBooks } from '@/api/books'
import { isRejected } from '@/api/outcome'
import { isRequestableId } from '@/hooks/scan/queryKeys'
import { getNextScanSessionsPage, loadMoreScanSessions } from '@/hooks/scan/useScanSessions'
import { bookKeys } from './queryKeys'

const retry = (failureCount: number, error: Error) => !isRejected(error) && failureCount < 1

export const bookSearchQueryOptions = (keyword: string) => {
  const queryKey = bookKeys.search(keyword)
  return infiniteQueryOptions({
    queryKey,
    // 검색어는 확정한 키에서 읽어 키와 어긋나지 않게 한다.
    queryFn: ({ queryKey: [, , term], pageParam, signal }) => searchBooks(term, pageParam, signal),
    initialPageParam: 0,
    getNextPageParam: getNextScanSessionsPage,
    retry,
  })
}

/** 더보기로 이어 보는 도서 검색(수동 식별). 언제 검색할지는 화면이 enabled로 정한다. */
export function useBookSearch(keyword: string, { enabled = true }: { enabled?: boolean } = {}) {
  const { fetchNextPage, ...query } = useInfiniteQuery({ ...bookSearchQueryOptions(keyword), enabled })
  return { ...query, loadMore: () => loadMoreScanSessions(fetchNextPage) }
}

export const bookQueryOptions = (bookId: number) =>
  queryOptions({
    queryKey: bookKeys.detail(bookId),
    queryFn: ({ signal }) => getBook(bookId, signal),
    enabled: isRequestableId(bookId),
    retry,
  })

export function useBook(bookId: number) {
  return useQuery(bookQueryOptions(bookId))
}
