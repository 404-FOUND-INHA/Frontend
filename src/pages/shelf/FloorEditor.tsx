import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { isApiError } from '@/api/ApiError'
import { floorLayoutOptions, floorListOptions, registerFloor, saveFloorLayout } from '@/api/shelfFloors'
import { scanKeys } from '@/hooks/scan/queryKeys'
import type { FloorChange, ShelfFloor, ShelfResponse } from '@/types/scan/shelf'
import { roomParams } from './shelfPaths'
import ShelfPlacementCanvas from './ShelfPlacementCanvas'
import { DEFAULT_SHELF_DEPTH_CM, DEFAULT_SHELF_WIDTH_CM } from './mapGeometry'

interface Draft extends Omit<FloorChange, 'placement'> {
  placement: Omit<FloorChange['placement'], 'zone' | 'floorNo'>
  key: string
  dirty: boolean
  placed: boolean
}

export default function FloorEditor({ floor }: { floor: ShelfFloor }) {
  const layout = useQuery(floorLayoutOptions(floor.id))
  if (layout.isError && !layout.data) return <button onClick={() => void layout.refetch()}>배치 다시 불러오기</button>
  if (!layout.data) return <p role="status">배치를 불러오는 중…</p>
  return <LayoutDraft floor={layout.data.floor} shelves={layout.data.shelves} />
}

function draft(index: number, shelf?: ShelfResponse): Draft {
  return {
    key: shelf ? String(shelf.id) : crypto.randomUUID(), id: shelf?.id ?? null,
    shelfCode: shelf?.shelfCode ?? '', dirty: !shelf, placed: !shelf || shelf.mapX !== null && shelf.mapY !== null,
    placement: {
      mapX: shelf?.mapX ?? 60 + index % 3 * 105, mapY: shelf?.mapY ?? 55 + Math.floor(index / 3) * 75,
      widthCm: shelf?.widthCm || DEFAULT_SHELF_WIDTH_CM, depthCm: shelf?.depthCm || DEFAULT_SHELF_DEPTH_CM,
      rotationDegree: shelf?.rotationDegree ?? 0 },
  }
}

const fields = [
  ['mapX', 'X (cm)', -99999999.99, 99999999.99], ['mapY', 'Y (cm)', -99999999.99, 99999999.99],
  ['widthCm', '너비 (cm)', 0.01, 999999.99], ['depthCm', '깊이 (cm)', 0.01, 999999.99],
  ['rotationDegree', '회전 (°)', 0, 360],
] as const

export function LayoutDraft({ floor, shelves = [] }: { floor?: ShelfFloor; shelves?: ShelfResponse[] }) {
  const [base] = useState(floor)
  const [zone, setZone] = useState(floor?.zone ?? '')
  const [number, setNumber] = useState(String(floor?.floorNo ?? ''))
  const room = { zone: zone.trim(), floorNo: Number(number) }
  const roomValid = room.zone.length > 0 && number !== '' && Number.isInteger(room.floorNo) &&
    room.floorNo >= 0 && room.floorNo <= 2147483647
  const roomChanged = !base || room.zone !== base.zone || room.floorNo !== base.floorNo
  const [items, setItems] = useState(() => shelves.map((s, i) => draft(i, s)))
  const [selected, select] = useState<string | null>(null)
  const [error, setError] = useState('')
  const item = items.find((s) => s.key === selected)
  const client = useQueryClient()
  const navigate = useNavigate()
  const save = useMutation({
    mutationFn: (changes: FloorChange[]) => base
      ? saveFloorLayout(base, changes, room)
      : registerFloor(room.zone, room.floorNo, changes),
    onSuccess: async (saved) => {
      await Promise.all([floorListOptions.queryKey, scanKeys.allShelves(), scanKeys.rooms(), ['auth', 'signupZones']].map((queryKey) =>
        client.invalidateQueries({ queryKey })))
      navigate(`/shelf?${roomParams(saved)}`, { replace: true })
    },
  })
  function edit(key: string, values: Partial<Draft['placement']>) {
    setItems((all) => all.map((s) => s.key === key
      ? { ...s, placed: true, dirty: true, placement: { ...s.placement, ...values } } : s))
    setError('')
  }
  function add() {
    const next = draft(items.length)
    setItems([...items, next])
    select(next.key)
    setError('')
  }
  function submit() {
    const changes = items.filter((s) => s.dirty)
    const codes = new Set<string>()
    for (const s of items) {
      const code = s.shelfCode.trim()
      const invalid = s.dirty && fields.some(([key, , min, max]) => {
        const n = s.placement[key]
        return !Number.isFinite(n) || n < min || n > max || Math.abs(n * 100 - Math.round(n * 100)) > 0.00001
      })
      if (!code || codes.has(code) || invalid) {
        select(s.key)
        setError(invalid ? '선택한 서가의 위치와 크기를 확인해 주세요.' : '각 서가에 서로 다른 코드를 입력해 주세요.')
        return
      }
      codes.add(code)
    }
    save.mutate(changes.map(({ id, shelfCode, placement }) => ({
      id, shelfCode: shelfCode.trim(), placement: { ...placement, ...room },
    })))
  }

  return <fieldset disabled={save.isPending}>
    <div className="placement-room">
      <label>자료실 이름<input required maxLength={30} value={zone} onChange={(e) => setZone(e.target.value)} /></label>
      <label>위치한 층<input required type="number" min="0" max="2147483647" value={number} onChange={(e) => setNumber(e.target.value)} /></label>
    </div>
    <div className="floor-tools"><strong>서가 {items.length}개</strong><button type="button" onClick={add}>+ 서가 추가</button></div>
    <ShelfPlacementCanvas selected={selected} onSelect={select}
      items={items.filter((s) => s.placed).map(({ key, shelfCode, placement: p }) => ({
        key, code: shelfCode, shape: { cx: p.mapX || 0, cy: p.mapY || 0, width: p.widthCm || 90, depth: p.depthCm || 30,
          rotation: p.rotationDegree || 0, sizeUnknown: false },
      }))}
      onMove={(key, mapX, mapY) => edit(key, { mapX, mapY })} />
    <p>{items.length ? '서가를 선택해 끌거나, 선택한 뒤 빈 곳을 눌러 옮기세요.' : '서가 추가를 눌러 이 자료실에 배치할 서가를 만드세요.'}</p>
    <div className="floor-shelves">{items.map((s) => <button key={s.key} type="button" aria-pressed={s.key === selected}
      onClick={() => select(s.key)}>{s.shelfCode || '새 서가'}{s.placed ? '' : ' · 위치 미등록'}</button>)}</div>
    {item && <>
      <label>서가 코드<input value={item.shelfCode} maxLength={50} readOnly={item.id !== null} placeholder="A-01"
        onChange={(e) => { setError(''); setItems(items.map((s) => s.key === item.key ? { ...s, shelfCode: e.target.value, dirty: true } : s)) }} /></label>
      {!item.placed && <button onClick={() => edit(item.key, {})}>지도에 배치</button>}
      <div className="placement-numbers">{fields.map(([key, label, min, max]) => <label key={key}>{label}
        <input type="number" min={min} max={max} step=".01" value={Number.isFinite(item.placement[key]) ? item.placement[key] : ''}
          onChange={(e) => edit(item.key, { [key]: e.target.valueAsNumber })} />
      </label>)}</div>
      {item.id === null && <button type="button" onClick={() => { setItems(items.filter((s) => s.key !== item.key)); select(null); setError('') }}>새 서가 제외</button>}
    </>}
    {(error || save.isError) && <p role="alert">{error || (isApiError(save.error) ? save.error.message : '배치를 저장하지 못했습니다.')}</p>}
    <button className="placement-save" type="button" disabled={save.isPending || !roomValid || (!roomChanged && !items.some((s) => s.dirty))} onClick={submit}>
      {save.isPending ? '저장 중…' : '저장'}
    </button>
  </fieldset>
}
