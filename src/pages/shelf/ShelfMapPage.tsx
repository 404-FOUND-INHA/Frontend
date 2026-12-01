import { useEffect } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import Page from '@/components/common/Page'
import { useLatestCompletedSession } from '@/hooks/scan/useLatestCompletedSession'
import { useScanPermission } from '@/hooks/scan/useScanPermission'
import { useShelf } from '@/hooks/scan/useShelf'
import { parseSessionId } from '@/pages/scan/scanDetailView'
import { useScanRooms } from '@/hooks/scan/useScanRooms'
import { formatRoomName } from '@/pages/scan/scanCreateForm'
import { toDisplayDate } from '@/pages/scan/scanListView'
import ShelfMapView, { ShelfMapActions, ShelfMapToolbar, type MapBasis, type MapProblem } from './ShelfMapView'
import { BASIS_DATE_TEXT } from './shelfMapText'
import { shelfPaths } from './shelfPaths'
import './shelfMap.css'

/** 서가 탭의 배치도. 선택한 자료실의 최근 확정 회차를 기준으로 한다. */
export default function ShelfMapPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const targetId = parseSessionId(params.get('shelfId') ?? undefined)
  const target = useShelf(targetId ?? Number.NaN)
  const { permission } = useScanPermission()
  const rooms = useScanRooms()
  const overall = useLatestCompletedSession()

  // 주소의 자료실이 없거나 목록에 없으면 가장 최근에 확정한 회차의 자료실, 그것도 없으면 첫 자료실이다.
  const requested = rooms.data?.find((r) => r.zone === params.get('zone'))
  const waitingDefault = overall.data === undefined && overall.errorUpdatedAt === 0
  const defaultRoom =
    requested ??
    (waitingDefault ? undefined : (rooms.data?.find((r) => r.zone === overall.data?.zone) ?? rooms.data?.[0]))
  const targetRoom = target.data?.zone ? { zone: target.data.zone, floorNo: target.data.floorNo } : undefined
  const room = targetId === null ? defaultRoom : targetRoom
  const roomOptions = rooms.data ?? []
  const options = targetRoom && !roomOptions.some((r) => r.zone === targetRoom.zone)
    ? [...roomOptions, targetRoom] : roomOptions
  const latest = useLatestCompletedSession(room?.zone)

  // 보고 있는 자료실을 주소에 남긴다. 서가 상세에서 돌아왔을 때 같은 자료실을 보여 준다.
  const shownZone = room?.zone
  const zoneParam = params.get('zone')
  useEffect(() => {
    if (targetId === null && shownZone !== undefined && shownZone !== zoneParam) setParams({ zone: shownZone }, { replace: true })
  }, [shownZone, zoneParam, targetId, setParams])

  const basis: MapBasis = latest.data
    ? { status: 'ready', session: latest.data }
    : latest.data === null
      ? { status: 'none' }
      : { status: latest.isError ? 'error' : 'loading' }

  const problems: MapProblem[] = []
  if (latest.isError) {
    problems.push({
      label: '최근 점검 회차',
      stale: latest.data !== undefined,
      retry: () => void latest.refetch({ cancelRefetch: false }),
    })
  }
  if (rooms.isError && rooms.data) {
    problems.push({ label: '자료실 목록', stale: true, retry: () => void rooms.refetch({ cancelRefetch: false }) })
  }

  // 앱 안에서 온 기록이 있을 때만 이전 화면으로 간다.
  const handleBack = () => {
    if ((window.history.state?.idx ?? 0) > 0) navigate(-1)
    else navigate('/', { replace: true })
  }

  return (
    <Page
      title="서가 배치도"
      onBack={handleBack}
      right={<ShelfMapActions />}
    >
      <div className="shelf-map">
        {permission === 'allowed' && (
          <Link className="shelf-edit-link" to={room
            ? `/shelf/layout?${new URLSearchParams({ zone: room.zone, floor: String(room.floorNo ?? 1) })}`
            : '/shelf/layout'}>서가 등록·배치</Link>
        )}
        {room ? (
          <>
            <ShelfMapToolbar
              room={
                <div className="shelf-map-select">
                  <select
                    aria-label="자료실"
                    value={room.zone}
                    onChange={(event) => setParams({ zone: event.target.value }, { replace: true })}
                  >
                    {options.map((item) => (
                      <option key={item.zone} value={item.zone}>
                        {formatRoomName(item.zone === room.zone ? room : item)}
                      </option>
                    ))}
                  </select>
                  <span className="shelf-map-room" aria-hidden="true">
                    {formatRoomName(room)}
                  </span>
                </div>
              }
              dateText={
                basis.status === 'ready'
                  ? `최근 점검: ${toDisplayDate(basis.session.finalizedAt) ?? '날짜 없음'}`
                  : BASIS_DATE_TEXT[basis.status]
              }
            />
            <ShelfMapView
              key={`${room.zone}:${targetId === null ? '' : location.key}:${basis.status === 'ready' ? basis.session.id : ''}`}
              initialShelfId={targetId}
              zone={room.zone}
              basis={basis}
              problems={problems}
              detailPath={(shelfId) => shelfPaths.detail(shelfId, basis.status === 'ready' ? basis.session.id : null)}
            />
          </>
        ) : targetId !== null ? (
          <div className="shelf-map-state" role="status">
            {target.isError ? <>
              <p>선택한 서가 정보를 불러오지 못했습니다.</p>
              <button type="button" className="scan-detail-btn" onClick={() => void target.refetch()}>다시 시도</button>
            </> : target.data ? '자료실이 등록되지 않은 서가입니다.' : '서가 위치를 불러오는 중…'}
          </div>
        ) : rooms.data?.length === 0 ? (
          <p className="shelf-map-state">등록된 자료실이 없습니다.</p>
        ) : rooms.isError && !rooms.data ? (
          <div className="shelf-map-state" role="alert">
            <p>자료실 목록을 불러오지 못했습니다.</p>
            <button
              type="button"
              className="scan-detail-btn"
              disabled={rooms.isFetching}
              onClick={() => void rooms.refetch({ cancelRefetch: false })}
            >
              다시 시도
            </button>
          </div>
        ) : (
          <p className="shelf-map-state" role="status">
            자료실을 불러오는 중…
          </p>
        )}
      </div>
    </Page>
  )
}
