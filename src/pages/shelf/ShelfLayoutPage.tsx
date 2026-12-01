import { useState, type FormEvent } from 'react'
import { useQueryClient, useMutation } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { createShelf, placeShelf } from '@/api/shelves'
import { isApiError } from '@/api/ApiError'
import Page from '@/components/common/Page'
import { scanKeys } from '@/hooks/scan/queryKeys'
import { useScanPermission } from '@/hooks/scan/useScanPermission'
import { useShelves } from '@/hooks/scan/useShelves'
import { useBack } from '@/pages/me/useBack'
import type { ShelfPlacement, ShelfResponse } from '@/types/scan/shelf'
import ShelfPlacementCanvas from './ShelfPlacementCanvas'
import { DEFAULT_SHELF_DEPTH_CM, DEFAULT_SHELF_WIDTH_CM } from './mapGeometry'
import './shelfLayoutForm.css'

export default function ShelfLayoutPage() {
  const back = useBack('/shelf')
  const { permission, retry } = useScanPermission()
  const allowed = permission === 'allowed'
  const shelves = useShelves({ includeInactive: true }, allowed)
  const [params] = useSearchParams()
  const [selected, setSelected] = useState('')
  const shelf = shelves.data?.find((s) => String(s.id) === selected)

  return (
    <Page title="서가 등록·배치" onBack={back}>
      <div className="placement-editor">
        {permission === 'failed' ? <p role="alert">사서 권한을 확인하지 못했습니다. <button onClick={retry}>다시 시도</button></p>
          : permission === 'denied' ? <p>사서 계정으로 서가를 등록하고 배치할 수 있습니다.</p>
          : shelves.isError ? <p role="alert">서가 목록을 불러오지 못했습니다. <button onClick={() => void shelves.refetch()}>다시 시도</button></p>
          : !allowed || !shelves.data ? <p role="status">서가 정보를 불러오는 중…</p>
          : <PlacementForm key={selected} shelves={shelves.data} shelf={shelf} selectShelf={setSelected}
              initialZone={params.get('zone') ?? ''} initialFloor={params.get('floor') ?? '1'} />}
      </div>
    </Page>
  )
}

interface FormProps {
  shelves: ShelfResponse[]
  shelf?: ShelfResponse
  selectShelf: (id: string) => void
  initialZone: string
  initialFloor: string
}

function PlacementForm({ shelves, shelf, selectShelf, initialZone, initialFloor }: FormProps) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const [code, setCode] = useState(shelf?.shelfCode ?? '')
  const [zone, setZone] = useState(shelf?.zone ?? initialZone)
  const [floor, setFloor] = useState(String(shelf?.floorNo ?? initialFloor))
  const [x, setX] = useState(String(shelf?.mapX ?? 100))
  const [y, setY] = useState(String(shelf?.mapY ?? 100))
  const [width, setWidth] = useState(String(shelf?.widthCm || DEFAULT_SHELF_WIDTH_CM))
  const [depth, setDepth] = useState(String(shelf?.depthCm || DEFAULT_SHELF_DEPTH_CM))
  const [rotation, setRotation] = useState(String(shelf?.rotationDegree ?? 0))
  const sameFloor = shelves.filter((s) => s.id !== shelf?.id && s.zone === zone.trim() && s.floorNo === Number(floor))
  const save = useMutation({
    mutationFn: (placement: ShelfPlacement) => shelf
      ? placeShelf(shelf.id, placement) : createShelf(code.trim(), placement),
    onSuccess: (saved) => {
      client.setQueryData(scanKeys.shelf(saved.id), saved)
      void client.invalidateQueries({ queryKey: scanKeys.allShelves() })
      void client.invalidateQueries({ queryKey: scanKeys.rooms() })
    },
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    if (save.isPending || !zone.trim() || !code.trim()) return
    save.mutate({
      zone: zone.trim(), floorNo: Number(floor), mapX: Number(x), mapY: Number(y),
      widthCm: Number(width), depthCm: Number(depth), rotationDegree: Number(rotation),
    }, {
      onSuccess: (saved) => {
        navigate(`/shelf?shelfId=${saved.id}`, { replace: true })
      },
    })
  }

  return (
    <form onSubmit={submit}>
      <fieldset disabled={save.isPending}>
        <label>배치할 서가
          <select value={shelf?.id ?? ''} onChange={(e) => selectShelf(e.target.value)}>
            <option value="">새 서가 등록</option>
            {shelves.map((s) => <option key={s.id} value={s.id}>{s.shelfCode} · {s.zone ?? '자료실 미지정'}{s.mapX == null || s.mapY == null ? ' · 위치 미등록' : ''}</option>)}
          </select>
        </label>
        <label>서가 코드<input required maxLength={50} value={code} readOnly={!!shelf} placeholder="A-01" onChange={(e) => setCode(e.target.value)} /></label>
        <div className="placement-room">
          <label>자료실<input required maxLength={30} list="placement-zones" value={zone} placeholder="인문과학정보실" onChange={(e) => setZone(e.target.value)} /></label>
          <datalist id="placement-zones">{[...new Set(shelves.map((s) => s.zone))].map((z) => z && <option key={z} value={z} />)}</datalist>
          <label>층<input required type="number" min="0" max="2147483647" value={floor} onChange={(e) => setFloor(e.target.value)} /></label>
        </div>
        <p>지도에서 서가를 놓을 위치를 누르거나 드래그하세요.</p>
        <ShelfPlacementCanvas shelves={sameFloor} code={code} draft={{
          cx: Number(x), cy: Number(y), width: Math.max(1, Number(width)), depth: Math.max(1, Number(depth)), rotation: Number(rotation), sizeUnknown: false,
        }} onMove={(cx, cy) => { setX(String(cx)); setY(String(cy)) }} />
        <div className="placement-numbers">
          <label>X (cm)<input required type="number" min="-99999999.99" max="99999999.99" step=".01" value={x} onChange={(e) => setX(e.target.value)} /></label>
          <label>Y (cm)<input required type="number" min="-99999999.99" max="99999999.99" step=".01" value={y} onChange={(e) => setY(e.target.value)} /></label>
          <label>너비 (cm)<input required type="number" min=".01" max="999999.99" step=".01" value={width} onChange={(e) => setWidth(e.target.value)} /></label>
          <label>깊이 (cm)<input required type="number" min=".01" max="999999.99" step=".01" value={depth} onChange={(e) => setDepth(e.target.value)} /></label>
          <label>회전 (°)<input required type="number" min="0" max="360" step=".01" value={rotation} onChange={(e) => setRotation(e.target.value)} /></label>
        </div>
        {save.isError && <p role="alert">{isApiError(save.error) ? save.error.message : '저장하지 못했습니다. 연결을 확인하고 다시 시도해 주세요.'}</p>}
        <button className="placement-save" type="submit" disabled={!zone.trim() || !code.trim()}>
          {save.isPending ? '저장 중…' : shelf ? '배치 저장' : '서가 등록'}
        </button>
      </fieldset>
    </form>
  )
}
