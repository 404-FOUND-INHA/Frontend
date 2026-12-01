import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { deleteFloor, floorListOptions, registerFloor, updateFloor } from '@/api/shelfFloors'
import { isApiError } from '@/api/ApiError'
import { scanKeys } from '@/hooks/scan/queryKeys'
import type { ShelfFloor } from '@/types/scan/shelf'
import './shelfLayoutForm.css'

type Action = { kind: 'add' } | { kind: 'edit' | 'delete'; floor: ShelfFloor }

interface Props {
  current?: ShelfFloor
  onClose: () => void
  onSaved: (floor: ShelfFloor | null, previous?: ShelfFloor) => void
}

export default function FloorSettingsDialog({ current, onClose, onSaved }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const floors = useQuery(floorListOptions)
  const client = useQueryClient()
  const [id, setId] = useState(current?.id)
  const selected = floors.data?.find((f) => f.id === id) ?? floors.data?.[0]
  const [action, setAction] = useState<Action | null>(null)
  const [zone, setZone] = useState('')
  const [number, setNumber] = useState('')
  const save = useMutation({
    mutationFn: async (op: Action) => {
      if (op.kind === 'add') return registerFloor(zone.trim(), Number(number))
      if (op.kind === 'edit') return updateFloor(op.floor, zone.trim(), Number(number))
      await deleteFloor(op.floor)
      return null
    },
    onSuccess: async (saved, op) => {
      await Promise.all([floorListOptions.queryKey, scanKeys.allShelves(), scanKeys.rooms(), ['auth', 'signupZones']]
        .map((queryKey) => client.invalidateQueries({ queryKey })))
      onSaved(saved, op.kind === 'add' ? undefined : op.floor)
    },
    onError: () => { void client.invalidateQueries({ queryKey: floorListOptions.queryKey }) },
  })
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  function begin(op: Action) {
    save.reset()
    setAction(op)
    setZone(op.kind === 'add' ? selected?.zone ?? '' : op.floor.zone)
    setNumber(op.kind === 'add' ? '' : String(op.floor.floorNo))
  }
  return (
    <dialog ref={ref} className="floor-settings placement-editor" aria-labelledby="floor-settings-title"
      onCancel={(e) => { e.preventDefault(); if (!save.isPending) onClose() }}>
      <header><h2 id="floor-settings-title">층 설정</h2>
        <button type="button" onClick={onClose} disabled={save.isPending}>닫기</button>
      </header>
      {floors.isError && !floors.data ? <button onClick={() => void floors.refetch()}>층 목록 다시 불러오기</button>
        : !floors.data ? <p role="status">층 목록을 불러오는 중…</p>
        : !action ? <>
          {selected ? <>
            <label>관리할 층<select value={selected.id} onChange={(e) => setId(Number(e.target.value))}>
              {floors.data.map((f) => <option value={f.id} key={f.id}>{f.zone} · {f.floorNo}층</option>)}
            </select></label>
            <div className="floor-settings-actions">
              <Link to={`/shelf/layout?id=${selected.id}`}>배치 편집</Link>
              <button onClick={() => begin({ kind: 'edit', floor: selected })}>층 정보 수정</button>
              <button className="floor-danger" onClick={() => begin({ kind: 'delete', floor: selected })}>층 삭제</button>
            </div>
          </> : <p>등록된 층이 없습니다.</p>}
          <button className="placement-save" onClick={() => begin({ kind: 'add' })}>새 층 추가</button>
        </> : <form onSubmit={(e) => { e.preventDefault(); if (!save.isPending) save.mutate(action) }}>
          <fieldset disabled={save.isPending}>
            {action.kind === 'delete' ? <>
              <strong>{action.floor.zone} · {action.floor.floorNo}층을 삭제할까요?</strong>
              <p>이 층의 서가는 위치 미지정으로 바뀝니다. 도서와 서가의 연결은 유지됩니다.</p>
            </> : <>
              <h3>{action.kind === 'add' ? '새 층 추가' : '층 정보 수정'}</h3>
              <div className="placement-room">
                <label>자료실<input required maxLength={30} list="floor-zones" value={zone} onChange={(e) => setZone(e.target.value)} /></label>
                <datalist id="floor-zones">{[...new Set(floors.data.map((f) => f.zone))].map((z) => <option key={z} value={z} />)}</datalist>
                <label>층 번호<input required type="number" min="0" max="2147483647" value={number} onChange={(e) => setNumber(e.target.value)} /></label>
              </div>
            </>}
            {save.isError && <p role="alert">{isApiError(save.error) ? save.error.message : '요청을 처리하지 못했습니다.'}</p>}
            <div className="floor-settings-actions">
              <button type="button" onClick={() => setAction(null)}>취소</button>
              <button className={action.kind === 'delete' ? 'floor-danger' : 'placement-save'}
                disabled={action.kind !== 'delete' && (!zone.trim() || number === '')}>
                {action.kind === 'delete' ? '삭제 확인' : '저장'}
              </button>
            </div>
          </fieldset>
        </form>}
    </dialog>
  )
}
