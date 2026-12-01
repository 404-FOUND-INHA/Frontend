import { useDisposalDecisions } from '@/hooks/disposal/useDisposalDecisions'
import { toDisplayDate } from '@/pages/scan/scanListView'

/** 홈에 보여 줄 최근 폐기 확정 도서 수 */
export const DISPOSED_PREVIEW_SIZE = 5

/** 자료실에서 사서가 "폐기 대상으로 선정"한 도서(폐기 확정)의 최근 목록과 전체 권수 */
export default function DisposedBooksCard({ zone, roomName }: { zone: string; roomName: string }) {
  const query = useDisposalDecisions({ decision: 'DISPOSE', zone, size: DISPOSED_PREVIEW_SIZE }, { staleTime: 0 })
  const total = query.data?.totalElements

  return (
    <section className="home-card" aria-labelledby="home-disposed-title">
      <div className="home-card-head">
        <h3 id="home-disposed-title" className="home-card-title">
          폐기 확정 도서
        </h3>
        <span className="home-card-meta">{total === undefined ? '' : `총 ${total}권`}</span>
      </div>
      <p className="home-card-room">{roomName}</p>
      <p className="home-card-sub">폐기 검토 후보 중 사서가 폐기 대상으로 선정한 도서</p>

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
              <li key={item.decisionId} className="home-disposed-item">
                <div className="home-disposed-main">
                  <p className="home-disposed-title">{item.title}</p>
                  <p className="home-disposed-meta">
                    {item.callNumber}
                    <span aria-hidden="true"> · </span>
                    {item.shelf ? `${item.shelf.shelfCode} 서가` : '서가 미지정'}
                  </p>
                </div>
                <div className="home-disposed-side">
                  {item.finalScore !== null && (
                    <span className="home-disposed-score" aria-label={`폐기 점수 ${item.finalScore}점`}>
                      {item.finalScore}점
                    </span>
                  )}
                  <span className="home-disposed-date">{toDisplayDate(item.decidedAt) ?? '-'} 확정</span>
                </div>
              </li>
            ))}
          </ul>
          {total !== undefined && total > query.data.content.length && (
            <p className="home-chart-note">최근 {query.data.content.length}권만 표시합니다</p>
          )}
        </>
      )}
    </section>
  )
}
