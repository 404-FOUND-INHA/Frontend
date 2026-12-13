import { useQuery } from '@tanstack/react-query'
import { mapRoomsOptions } from '@/api/shelfFloors'
import { useEffect, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { Box, Grid2X2 } from 'lucide-react'
import { SettingsIcon } from '@/components/common/icons'
import FloorSettingsDialog from './FloorSettingsDialog'
import Page from '@/components/common/Page'
import { useScanSession } from '@/hooks/scan/useScanSession'
import { useScanPermission } from '@/hooks/scan/useScanPermission'
import { useShelf } from '@/hooks/scan/useShelf'
import { useViewPreference } from '@/hooks/useViewPreference'
import { parseSessionId } from '@/pages/scan/scanDetailView'
import RoomSelect from './RoomSelect'
import ShelfMapView, { ShelfMapActions, ShelfMapToolbar, type MapBasis, type MapProblem } from './ShelfMapView'
import { BASIS_DATE_TEXT, latestInspectionText } from './shelfMapText'
import { roomParams, shelfPaths } from './shelfPaths'
import './shelfMap.css'

/** 서가 탭의 배치도. 선택한 서가 또는 자료실에서 결과를 받은 최근 회차를 표시한다. */
export default function ShelfMapPage() {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const [savedView, saveView] = useViewPreference('shelf-view')
  const pixel = (params.get('view') ?? savedView) === 'pixel'
  const targetId = parseSessionId(params.get('shelfId') ?? undefined)
  const target = useShelf(targetId ?? Number.NaN)
  const { permission } = useScanPermission()
  const rooms = useQuery(mapRoomsOptions)
  const zoneParam = params.get('zone')
  const floorParam = params.get('floor')
  const targetRoom = target.data?.zone ? { zone: target.data.zone, floorNo: target.data.floorNo } : undefined
  const options = [...(rooms.data ?? [])].sort((a, b) =>
    a.zone.localeCompare(b.zone, 'ko') || (a.floorNo ?? Infinity) - (b.floorNo ?? Infinity))
  const requested = options.find((r) => r.zone === zoneParam && (floorParam === null || String(r.floorNo ?? '') === floorParam))
  const defaultRoom = zoneParam && rooms.isFetching ? undefined : rooms.data?.[0]
  const room = targetId === null ? requested ?? defaultRoom : targetRoom
  const registered = options.find((r) => r.zone === room?.zone && r.floorNo === room.floorNo)
  const selection = room && roomParams(room).toString()
  // 상세에서 돌아올 때 선택도 복원한다. 새 검색·자료실 이동은 새 기록의 선택을 따른다.
  const choice = location.state?.selectedShelfId
  const selectedId: number | null = choice === null || Number.isSafeInteger(choice) ? choice : targetId
  const latestId = (selectedId === null ? null : registered?.shelfSessions?.[selectedId]) ?? registered?.latestSessionId
  const latest = useScanSession(latestId ?? Number.NaN)
  useEffect(() => {
    if (targetId === null && (!zoneParam || requested) && selection) {
      const next = new URLSearchParams(selection)
      if (pixel) next.set('view', 'pixel')
      if (next.toString() !== params.toString()) setParams(next, { replace: true, state: location.state })
    }
  }, [selection, targetId, params, setParams, zoneParam, requested, pixel, location.state])

  function changeView(showPixel: boolean) {
    if (pixel === showPixel) return
    saveView(showPixel ? 'pixel' : 'map')
    const next = new URLSearchParams(params)
    if (showPixel) next.set('view', 'pixel')
    else next.delete('view')
    setParams(next, { replace: true, state: location.state })
  }

  const basis: MapBasis = latest.data ? { status: 'ready', session: latest.data }
    : latest.isError || (rooms.isError && !rooms.data) ? { status: 'error' }
    : rooms.isPending || latestId != null ? { status: 'loading' } : { status: 'none' }

  const problems: MapProblem[] = []
  if (latest.isError) {
    problems.push({
      label: '최근 점검 회차',
      stale: latest.data !== undefined,
      retry: () => void latest.refetch({ cancelRefetch: false }),
    })
  }
  if (rooms.isError && (rooms.data || targetRoom)) {
    problems.push({ label: '자료실 목록', stale: !!rooms.data, retry: () => void rooms.refetch({ cancelRefetch: false }) })
  }

  const settingsButton = permission === 'allowed' && (
    <button type="button" className="floor-config-button" aria-label="자료실 설정" title="자료실 설정"
      aria-haspopup="dialog" onClick={() => setSettingsOpen(true)}><SettingsIcon size={18} /></button>
  )

  return (
    <Page title="서가 배치도" right={<ShelfMapActions />}>
      <div className="shelf-map">
        {permission === 'allowed' && settingsOpen && <FloorSettingsDialog currentId={registered?.id}
          onClose={() => setSettingsOpen(false)}
          onDeleted={(deleted) => {
            setSettingsOpen(false)
            if (!room || (deleted.zone === room.zone && deleted.floorNo === room.floorNo)) {
              setParams(pixel ? { view: 'pixel' } : {}, { replace: true })
            }
          }} />}
        {!room && settingsButton && <div className="shelf-map-toolbar">{settingsButton}</div>}
        {room ? (
          <>
            <ShelfMapToolbar
              room={
                <div className="shelf-map-picker">
                  <RoomSelect selected={room} rooms={registered ? options : [...options, room]}
                    onSelect={(next) => {
                      const query = roomParams(next)
                      if (pixel) query.set('view', 'pixel')
                      setParams(query, { replace: true })
                    }} />
                  {settingsButton}
                </div>
              }
              viewSwitch={
                <div className="shelf-view-switch" role="group" aria-label="서가 보기 방식">
                  <button type="button" aria-pressed={!pixel} onClick={() => changeView(false)}>
                    <Grid2X2 size={16} aria-hidden />배치도
                  </button>
                  <button type="button" aria-pressed={pixel} onClick={() => changeView(true)}>
                    <Box size={17} aria-hidden />픽셀 뷰
                  </button>
                </div>
              }
              dateText={
                basis.status === 'ready'
                  ? latestInspectionText(basis.session)
                  : BASIS_DATE_TEXT[basis.status]
              }
            />
            <ShelfMapView
              key={`${selection}:${targetId ?? ''}`}
              pixel={pixel}
              selection={{
                id: selectedId,
                onSelect: (selectedShelfId) => {
                  if (selectedShelfId !== selectedId) setParams(params, { replace: true, state: { selectedShelfId } })
                },
              }}
              floorNo={room.floorNo}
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
