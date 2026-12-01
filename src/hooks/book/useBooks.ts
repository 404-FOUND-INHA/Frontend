import { infiniteQueryOptions, queryOptions, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { getBook, searchBooks } from '@/api/books'
import { isRejected } from '@/api/outcome'
import { isRequestableId } from '@/hooks/scan/queryKeys'
import { getNextScanSessionsPage, loadMoreScanSessions } from '@/hooks/scan/useScanSessions'
import type { BookSearchParams } from '@/types/book'
import { bookKeys } from './queryKeys'

const retry = (failureCount: number, error: Error) => !isRejected(error) && failureCount < 1

export const bookSearchQueryOptions = (params?: Omit<BookSearchParams, 'page'>) => {
  const queryKey = bookKeys.search(params)
  return infiniteQueryOptions({
    queryKey,
    // 요청 조건은 확정한 키에서 읽어 키와 어긋나지 않게 한다.
    queryFn: ({ queryKey: [, , filter], pageParam }) => searchBooks({ ...filter, page: pageParam }),
    initialPageParam: 0,
    getNextPageParam: getNextScanSessionsPage,
    retry,
  })
}

/** 도서 검색. 언제 검색할지(검색어가 있을 때만 등)는 화면이 enabled로 정한다. 더보기는 loadMore를 쓴다. */
export function useBookSearch(params?: Omit<BookSearchParams, 'page'>, { enabled = true }: { enabled?: boolean } = {}) {
  const { fetchNextPage, ...query } = useInfiniteQuery({ ...bookSearchQueryOptions(params), enabled })
  return { ...query, loadMore: () => loadMoreScanSessions(fetchNextPage) }
}

export const bookQueryOptions = (bookId: number) =>
  queryOptions({
    queryKey: bookKeys.detail(bookId),
    queryFn: () => getBook(bookId),
    enabled: isRequestableId(bookId),
    retry,
  })

export function useBook(bookId: number) {
  return useQuery(bookQueryOptions(bookId))
}
