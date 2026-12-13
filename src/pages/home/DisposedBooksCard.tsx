import { Link } from 'react-router-dom'
import { ChevronRightIcon } from '@/components/common/icons'
import { useDisposalDecisions } from '@/hooks/disposal/useDisposalDecisions'
import DisposedBookItem from './DisposedBookItem'
import { disposedListPath } from './disposedPaths'

/** 홈에 보여 줄 최근 폐기 확정 도서 수 */
export const DISPOSED_PREVIEW_SIZE = 5

/** 전체 서가의 폐기 확정 도서 수와 최근 확정 목록 */
export default function DisposedBooksCard() {
  const query = useDisposalDecisions({ decision: 'DISPOSE', size: DISPOSED_PREVIEW_SIZE }, { staleTime: 0 })
  const total = query.data?.totalElements

  return (
    <section className="home-card" aria-labelledby="home-disposed-title">
      <div className="home-card-head">
        <h3 id="home-disposed-title" className="home-card-title">
          폐기 확정 도서
        </h3>
        <span className="home-card-meta">{total === undefined ? '' : `총 ${total}권`}</span>
      </div>
      <p className="home-card-sub">전체 서가 기준 · 최근 확정 순</p>

      {query.isPending ? (
        <p className="home-chart-empty">불러오는 중…</p>
      ) : query.isError ? (
        <div className="home-notice" role="alert">
          <span>폐기 확정 도서를 불러오지 못했습니다</span>
          <button type="button" className="home-retry" disabled={query.isFetching} onClick={() => void query.refetch()}>
            {query.isFetching ? '불러오는 중…' : '다시 시도'}
          </button>
        </div>
      ) : query.data.content.length === 0 ? (
        <p className="home-chart-empty">폐기 확정된 도서가 없습니다</p>
      ) : (
        <>
          <ul className="home-disposed">
            {query.data.content.map((item) => (
              <DisposedBookItem key={item.decisionId} item={item} />
            ))}
          </ul>
          {total !== undefined && total > query.data.content.length && (
            <p className="home-chart-note">최근 {query.data.content.length}권만 표시합니다</p>
          )}
        </>
      )}
      <Link to={disposedListPath()} className="home-more">
        상세보기
        <ChevronRightIcon size={16} />
      </Link>
    </section>
  )
}
