import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { deleteFloor, floorListOptions } from '@/api/shelfFloors'
import { isApiError } from '@/api/ApiError'
import { formatRoomName } from '@/pages/scan/scanCreateForm'
import { scanKeys } from '@/hooks/scan/queryKeys'
import type { ShelfFloor } from '@/types/scan/shelf'
import './shelfLayoutForm.css'

interface Props {
  currentId?: number | null
  onClose: () => void
  onDeleted: (room: ShelfFloor) => void
}

export default function FloorSettingsDialog({ currentId, onClose, onDeleted }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const floors = useQuery(floorListOptions)
  const client = useQueryClient()
  const navigate = useNavigate()
  const [id, setId] = useState(currentId)
  const selected = id === undefined ? floors.data?.[0] : floors.data?.find((floor) => floor.id === id)
  const [confirm, setConfirm] = useState<ShelfFloor>()
  const remove = useMutation({
    mutationFn: deleteFloor,
    onSuccess: async (_, room) => {
      await Promise.all([floorListOptions.queryKey, scanKeys.allShelves(), scanKeys.rooms(), ['auth', 'signupZones']]
        .map((queryKey) => client.invalidateQueries({ queryKey })))
      onDeleted(room)
    },
    onError: () => { void client.invalidateQueries({ queryKey: floorListOptions.queryKey }) },
  })
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog ref={ref} className="floor-settings placement-editor" aria-labelledby="floor-settings-title"
      onCancel={(e) => { e.preventDefault(); if (!remove.isPending) onClose() }}>
      <header><h2 id="floor-settings-title">자료실 설정</h2>
        <button type="button" onClick={onClose} disabled={remove.isPending}>닫기</button>
      </header>
      {confirm ? <fieldset disabled={remove.isPending}>
        <strong>자료실을 삭제할까요?</strong>
        <p>{formatRoomName(confirm)}</p>
        <p>이 자료실의 서가는 위치 미지정으로 바뀝니다. 도서와 서가의 연결은 유지됩니다.</p>
        {remove.isError && <p role="alert">{isApiError(remove.error) ? remove.error.message : '삭제하지 못했습니다.'}</p>}
        <div className="floor-settings-actions">
          <button onClick={() => { setConfirm(undefined); remove.reset() }}>취소</button>
          <button className="floor-danger" onClick={() => remove.mutate(confirm)}>삭제 확인</button>
        </div>
      </fieldset> : <>
        {selected ? <>
          {currentId === undefined ? <label>관리할 자료실<select value={selected.id} onChange={(e) => setId(Number(e.target.value))}>
            {floors.data?.map((floor) => <option key={floor.id} value={floor.id}>{formatRoomName(floor)}</option>)}
          </select></label> : <strong>{formatRoomName(selected)}</strong>}
          <div className="floor-settings-actions">
            <button onClick={() => navigate(`/shelf/layout?id=${selected.id}`)}>편집</button>
            <button className="floor-danger" onClick={() => setConfirm(selected)}>삭제</button>
          </div>
        </> : floors.isError ? <button onClick={() => void floors.refetch()}>자료실 목록 다시 불러오기</button>
          : <p role="status">{floors.isPending ? '자료실 목록을 불러오는 중…' : '등록된 배치도가 없습니다.'}</p>}
        <button className="placement-save" onClick={() => navigate('/shelf/layout?new')}>새 자료실 추가</button>
      </>}
    </dialog>
  )
}
