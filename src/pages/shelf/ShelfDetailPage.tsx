import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ERROR_CODE, isApiError } from '@/api/ApiError'
import { completedSessionsQueryOptions } from '@/hooks/scan/useLatestCompletedSession'
import { useScanSession } from '@/hooks/scan/useScanSession'
import { mapRoomsOptions } from '@/api/shelfFloors'
import { useShelf } from '@/hooks/scan/useShelf'
import { getDetailViewState, parseSessionId } from '@/pages/scan/scanDetailView'
import { toDisplayDate } from '@/pages/scan/scanListView'
import { scanPaths } from '@/pages/scan/scanPaths'
import ShelfDetailLayout from './ShelfDetailLayout'
import ShelfDetailView from './detail/ShelfDetailView'
import { BASIS_DATE_TEXT, sessionDateText } from './shelfMapText'
import { focusFrom, isFromMap, roomParams, shelfPaths } from './shelfPaths'
import type { MapBasis, MapProblem } from './useShelfRoundData'

const SESSION_MESSAGE = {
  invalid: '올바르지 않은 회차 주소입니다',
  notFound: '장서점검 회차를 찾을 수 없습니다',
  badRequest: '잘못된 요청입니다',
  error: '회차 정보를 불러오지 못했습니다',
} as const

/**
 * 서가 탭의 서가 상세. 주소의 session이 기준 회차다. 없으면 서가가 속한 자료실의 최근 확정 회차를 정해
 * 주소에 남긴다.
 */
export default function ShelfDetailPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const shelfId = parseSessionId(useParams().shelfId)
  const raw = params.get('session')
  const requested = raw === null ? null : parseSessionId(raw)

  const shelfQuery = useShelf(shelfId ?? Number.NaN)
  const rooms = useQuery(mapRoomsOptions)
  const shelf = shelfQuery.data
  const latestId = rooms.data?.find((r) => r.zone === shelf?.zone && r.floorNo === shelf.floorNo)?.latestSessionId
  const sessionQuery = useScanSession(requested ?? (raw === null ? latestId : null) ?? Number.NaN)
  // 배치도가 받아 둔 확정 회차 목록에 있으면 다시 기다리지 않고 쓴다.
  const completed = useQuery(completedSessionsQueryOptions())
  const requestedSession =
    requested === null ? undefined : (sessionQuery.data ?? completed.data?.find((s) => s.id === requested))
  const zone = raw === null ? (shelfQuery.data?.zone ?? undefined) : (requestedSession?.zone ?? undefined)

  const resolvedId = raw === null && shelfId !== null && zone !== undefined ? latestId ?? undefined : undefined
  const { state } = location
  useEffect(() => {
    if (resolvedId !== undefined) setParams({ session: String(resolvedId) }, { replace: true, state })
  }, [resolvedId, state, setParams])

  // 앱 안의 배치도에서 왔으면 그 기록으로, 주소로 들어왔으면 서가 자료실의 배치도로 간다.
  const handleBack = () => {
    if (isFromMap(location.state)) navigate(-1)
    else if (shelf?.zone) navigate(`/shelf?${roomParams({ zone: shelf.zone, floorNo: shelf.floorNo })}`, { replace: true })
    else navigate(shelfPaths.map(zone), { replace: true })
  }
  // toList: 점검 회차를 보여 줄 수 없을 때 회차 목록으로 가는 경로를 함께 둔다.
  const message = (text: string, retry?: () => void, toList = false) => (
    <ShelfDetailLayout onBack={handleBack}>
      <div className="shelf-map-state" role="alert">
        <p>{text}</p>
        {retry && (
          <button type="button" className="scan-detail-btn" onClick={retry}>
            다시 시도
          </button>
        )}
        {toList && (
          <Link to={scanPaths.list} replace className="scan-detail-btn scan-detail-btn--ghost">
            목록으로
          </Link>
        )}
      </div>
    </ShelfDetailLayout>
  )
  const loading = (
    <ShelfDetailLayout onBack={handleBack}>
      <p className="shelf-map-state" role="status">
        불러오는 중…
      </p>
    </ShelfDetailLayout>
  )

  if (shelfId === null) return message('올바르지 않은 서가 주소입니다')

  let basis: MapBasis
  const problems: MapProblem[] = []
  if (raw !== null) {
    const view = getDetailViewState({
      idValid: requested !== null,
      isPending: sessionQuery.isPending && !requestedSession,
      isError: sessionQuery.isError,
      isFetching: sessionQuery.isFetching,
      hasData: requestedSession !== undefined,
      error: sessionQuery.error,
    })
    if (view.body === 'loading') return loading
    if (view.body !== 'content') {
      const retry = view.body === 'error' ? () => void sessionQuery.refetch() : undefined
      return message(SESSION_MESSAGE[view.body], retry, true)
    }
    const session = requestedSession!
    if (session.zone === null) return message('자료실 정보가 없는 회차라 서가를 표시할 수 없습니다')
    basis = { status: 'ready', session }
    if (view.refreshError) {
      problems.push({
        label: '회차 정보',
        stale: true,
        retry: () => void sessionQuery.refetch({ cancelRefetch: false }),
      })
    }
  } else {
    if (!shelfQuery.data) {
      const { error } = shelfQuery
      if (isApiError(error) && error.code === ERROR_CODE.SHELF_NOT_FOUND) return message('서가를 찾을 수 없습니다')
      return shelfQuery.isError
        ? message('서가 정보를 불러오지 못했습니다', () => void shelfQuery.refetch())
        : loading
    }
    if (shelfQuery.data.zone === null) return message('자료실 정보가 없는 서가라 상세를 표시할 수 없습니다')
    basis = sessionQuery.data ? { status: 'ready', session: sessionQuery.data }
      : rooms.isError || sessionQuery.isError ? { status: 'error' }
      : rooms.isPending || latestId != null ? { status: 'loading' } : { status: 'none' }
    if (rooms.isError || sessionQuery.isError) {
      const failed = rooms.isError ? rooms : sessionQuery
      problems.push({ label: '최근 점검 회차', stale: failed.data !== undefined,
        retry: () => void failed.refetch({ cancelRefetch: false }) })
    }
  }

  const session = basis.status === 'ready' ? basis.session : null
  // 그사이 새 회차가 확정됐거나, 최근 회차를 확인하지 못하면 기준 회차를 최근 점검이라고 하지 않는다.
  const isLatest = session !== null && !rooms.isError && latestId === session.id
  const dateText =
    basis.status !== 'ready'
      ? BASIS_DATE_TEXT[basis.status]
      : isLatest
        ? `최근 점검: ${toDisplayDate(session!.finalizedAt) ?? '날짜 없음'}`
        : sessionDateText(session!)

  return (
    <ShelfDetailLayout onBack={handleBack}>
      <ShelfDetailView
        key={`${shelfId}:${session?.id ?? ''}`}
        shelfId={shelfId}
        zone={zone!}
        basis={basis}
        dateText={dateText}
        problems={problems}
        focus={focusFrom(location.state)}
      />
    </ShelfDetailLayout>
  )
}
