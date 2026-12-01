import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useScanSession } from '@/hooks/scan/useScanSession'
import { getDetailViewState, parseSessionId } from '@/pages/scan/scanDetailView'
import { scanPaths } from '@/pages/scan/scanPaths'
import ShelfDetailLayout from './ShelfDetailLayout'
import ShelfDetailView from './detail/ShelfDetailView'
import { sessionDateText } from './shelfMapText'
import { focusFrom, isFromMap, sessionDetailBackPath } from './shelfPaths'

const BODY_MESSAGE = {
  invalid: '올바르지 않은 회차 주소입니다',
  notFound: '장서점검 회차를 찾을 수 없습니다',
  badRequest: '잘못된 요청입니다',
  error: '회차 정보를 불러오지 못했습니다',
} as const

/** 회차 배치도에서 들어오는 서가 상세. 회차와 자료실이 고정된다. */
export default function SessionShelfDetailPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const params = useParams()
  const id = parseSessionId(params.sessionId)
  const shelfId = parseSessionId(params.shelfId)
  const query = useScanSession(id ?? Number.NaN)
  const view = getDetailViewState({
    idValid: id !== null,
    isPending: query.isPending,
    isError: query.isError,
    isFetching: query.isFetching,
    hasData: query.data !== undefined,
    error: query.error,
  })
  const session = view.body === 'content' ? query.data : undefined

  const handleBack = () => {
    if (isFromMap(location.state)) navigate(-1)
    else navigate(sessionDetailBackPath(id, view.body === 'notFound'), { replace: true })
  }

  return (
    <ShelfDetailLayout onBack={handleBack}>
      {shelfId === null ? (
        <p className="shelf-map-state" role="alert">
          올바르지 않은 서가 주소입니다
        </p>
      ) : view.body === 'loading' ? (
        <p className="shelf-map-state" role="status">
          불러오는 중…
        </p>
      ) : view.body !== 'content' || !session ? (
        <div className="shelf-map-state" role="alert">
          <p>{BODY_MESSAGE[view.body === 'content' ? 'error' : view.body]}</p>
          {view.body === 'error' && (
            <button type="button" className="scan-detail-btn" disabled={view.busy} onClick={() => void query.refetch()}>
              {view.busy ? '불러오는 중…' : '다시 시도'}
            </button>
          )}
          <Link to={scanPaths.list} replace className="scan-detail-btn scan-detail-btn--ghost">
            목록으로
          </Link>
        </div>
      ) : session.zone === null ? (
        <p className="shelf-map-state">자료실 정보가 없는 회차라 서가를 표시할 수 없습니다.</p>
      ) : (
        <ShelfDetailView
          key={`${shelfId}:${session.id}`}
          shelfId={shelfId}
          zone={session.zone}
          basis={{ status: 'ready', session }}
          dateText={sessionDateText(session)}
          focus={focusFrom(location.state)}
          problems={
            view.body === 'content' && view.refreshError
              ? [{ label: '회차 정보', stale: true, retry: () => void query.refetch({ cancelRefetch: false }) }]
              : []
          }
        />
      )}
    </ShelfDetailLayout>
  )
}
