import { useInfiniteQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { getInspections } from '@/api/bookCatalog'
import { bookKeys } from '@/hooks/book/queryKeys'
import { getNextScanSessionsPage } from '@/hooks/scan/useScanSessions'
import { FROM_LIST_STATE, scanPaths } from '@/pages/scan/scanPaths'
import type { Inspection } from '@/types/bookCatalog'

const resultLabels: Record<Inspection['result'], string> = {
  NORMAL: '정상', MISPLACED: '오배치', RELOCATED: '이동 완료',
  PENDING: '소재불명 후보', FOUND: '찾음', NOT_FOUND: '미발견', LOST_CANDIDATE: '분실 후보', RESOLVED: '종결',
}

export default function InspectionHistory({ bookId }: { bookId: number }) {
  const query = useInfiniteQuery({
    queryKey: bookKeys.inspections(bookId),
    queryFn: ({ pageParam, signal }) => getInspections(bookId, pageParam, signal),
    initialPageParam: 0,
    getNextPageParam: getNextScanSessionsPage,
  })
  const rows = query.data?.pages.flatMap((page) => page.content) ?? []
  return (
    <section className="catalog-history">
      <h3>점검 이력</h3>
      {query.isPending && <p role="status">불러오는 중…</p>}
      {query.isSuccess && !rows.length && <p>점검 이력이 없습니다.</p>}
      {rows.map((row, index) => (
        <article key={`${row.sessionId}-${index}`}>
          <div>
            <Link to={scanPaths.detail(row.sessionId)} state={FROM_LIST_STATE}>{row.sessionName}</Link>
            <p>{[row.inspectedAt.slice(0, 10).replaceAll('-', '.'), row.shelfCode, resultLabels[row.result]]
              .filter(Boolean).join(' · ')}</p>
          </div>
          {row.finalScore !== null && (
            <Link to={`/books/${bookId}/evaluation/${row.sessionId}`} aria-label={`가치평가 ${row.finalScore}점`}>
              {row.finalScore}점
            </Link>
          )}
        </article>
      ))}
      {query.isError ? <button onClick={() => void (query.isFetchNextPageError
        ? query.fetchNextPage() : query.refetch())}>다시 시도</button>
        : query.hasNextPage && <button disabled={query.isFetching}
          onClick={() => void query.fetchNextPage({ cancelRefetch: false })}>더 보기</button>}
    </section>
  )
}
