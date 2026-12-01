import { useQuery } from '@tanstack/react-query'
import { floorListOptions } from '@/api/shelfFloors'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { SettingsIcon } from '@/components/common/icons'
import FloorSettingsDialog from './FloorSettingsDialog'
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
  const [settingsOpen, setSettingsOpen] = useState(false)
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const targetId = parseSessionId(params.get('shelfId') ?? undefined)
  const target = useShelf(targetId ?? Number.NaN)
  const { permission } = useScanPermission()
  const rooms = useScanRooms()
  const floors = useQuery(floorListOptions)
  const roomOptions: { zone: string; floorNo: number | null }[] = [...(rooms.data ?? [])]
  for (const floor of floors.data ?? []) {
    if (!roomOptions.some((r) => r.zone === floor.zone)) roomOptions.push(floor)
  }
  const overall = useLatestCompletedSession()

  // 주소의 자료실이 없거나 목록에 없으면 가장 최근에 확정한 회차의 자료실, 그것도 없으면 첫 자료실이다.
  const zoneParam = params.get('zone')
  const requested = roomOptions.find((r) => r.zone === zoneParam)
  const waitingDefault = overall.data === undefined && overall.errorUpdatedAt === 0
  const defaultRoom =
    requested ??
    (waitingDefault || (zoneParam && floors.isPending && !rooms.data?.length) ? undefined : (roomOptions.find((r) => r.zone === overall.data?.zone) ?? roomOptions[0]))
  const targetRoom = target.data?.zone ? { zone: target.data.zone, floorNo: target.data.floorNo } : undefined
  const room = targetId === null ? defaultRoom : targetRoom
  const roomFloors = (floors.data ?? []).filter((f) => f.zone === room?.zone)
  const focusedFloor = targetRoom?.floorNo ?? roomFloors.find((f) => String(f.floorNo) === params.get('floor'))?.floorNo
  const editFloor = roomFloors.find((f) => f.floorNo === (focusedFloor ?? room?.floorNo)) ?? roomFloors[0]
  const options = targetRoom && !roomOptions.some((r) => r.zone === targetRoom.zone)
    ? [...roomOptions, targetRoom] : roomOptions
  const latest = useLatestCompletedSession(room?.zone)

  // 보고 있는 자료실을 주소에 남긴다. 서가 상세에서 돌아왔을 때 같은 자료실을 보여 준다.
  const shownZone = room?.zone
  useEffect(() => {
    if ((!zoneParam || !floors.isPending) && targetId === null && shownZone !== undefined && shownZone !== zoneParam) setParams({ zone: shownZone }, { replace: true })
  }, [shownZone, zoneParam, targetId, setParams, floors.isPending])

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

  const settingsButton = permission === 'allowed' && (
    <button type="button" className="floor-config-button" aria-label="층 설정" title="층 설정"
      aria-haspopup="dialog" onClick={() => setSettingsOpen(true)}><SettingsIcon size={18} /></button>
  )

  return (
    <Page
      title="서가 배치도"
      onBack={handleBack}
      right={<ShelfMapActions />}
    >
      <div className="shelf-map">
        {permission === 'allowed' && settingsOpen && <FloorSettingsDialog current={editFloor}
          onClose={() => setSettingsOpen(false)}
          onSaved={(saved, previous) => {
            setSettingsOpen(false)
            if (saved) setParams({ zone: saved.zone, floor: String(saved.floorNo) }, { replace: true })
            else if (previous && (previous.id === editFloor?.id ||
              (previous.zone === zoneParam && String(previous.floorNo) === params.get('floor')) ||
              (targetId !== null && target.data?.zone === null))) {
              setParams({}, { replace: true })
            }
          }} />}
        {!room && settingsButton && <div className="shelf-map-toolbar">{settingsButton}</div>}
        {floors.isError && <p className="shelf-map-state" role="alert">
          층 목록을 불러오지 못했습니다. <button onClick={() => void floors.refetch()}>다시 시도</button>
        </p>}
        {room ? (
          <>
            <ShelfMapToolbar
              room={
                <div className="shelf-map-picker">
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
                      {formatRoomName({ ...room, floorNo: focusedFloor ?? room.floorNo })}
                    </span>
                  </div>
                  {settingsButton}
                </div>
              }
              dateText={
                basis.status === 'ready'
                  ? `최근 점검: ${toDisplayDate(basis.session.finalizedAt) ?? '날짜 없음'}`
                  : BASIS_DATE_TEXT[basis.status]
              }
            />
            <ShelfMapView
              key={`${room.zone}:${focusedFloor ?? ''}:${targetId === null ? '' : location.key}:${basis.status === 'ready' ? basis.session.id : ''}`}
              initialShelfId={targetId}
              registeredFloors={roomFloors.map((f) => f.floorNo)}
              requestedFloor={focusedFloor}
              onFloorChange={(floor) => {
                if (floor !== null) setParams({ zone: room.zone, floor: String(floor) }, { replace: true })
              }}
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
        ) : rooms.data?.length === 0 && !floors.isPending ? (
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
