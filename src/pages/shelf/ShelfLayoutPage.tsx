import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { floorListOptions, registerFloor } from '@/api/shelfFloors'
import { isApiError } from '@/api/ApiError'
import Page from '@/components/common/Page'
import { useScanPermission } from '@/hooks/scan/useScanPermission'
import { useBack } from '@/pages/me/useBack'
import FloorEditor from './FloorEditor'
import './shelfLayoutForm.css'

export default function ShelfLayoutPage() {
  const back = useBack('/shelf')
  const { permission, retry } = useScanPermission()
  const floors = useQuery({ ...floorListOptions, enabled: permission === 'allowed' })
  const [params] = useSearchParams()
  const id = params.get('id')
  const floor = floors.data?.find((f) => String(f.id) === id)
  const [zone, setZone] = useState('')
  const [number, setNumber] = useState('')
  const navigate = useNavigate()
  const client = useQueryClient()
  const create = useMutation({
    mutationFn: () => registerFloor(zone.trim(), Number(number)),
    onSuccess: (added) => {
      client.setQueryData(floorListOptions.queryKey, (old: typeof floors.data) => [...(old ?? []), added])
      void client.invalidateQueries({ queryKey: floorListOptions.queryKey })
      navigate(`/shelf/layout?id=${added.id}`)
    },
  })
  return (
    <Page title={floor ? `${floor.zone} · ${floor.floorNo}층 배치` : '층 관리'} onBack={back}>
      <div className="placement-editor">
        {permission === 'denied' ? <p>사서 계정으로 층을 관리할 수 있습니다.</p>
          : permission === 'failed' ? <button onClick={retry}>권한 다시 확인</button>
          : floors.isError ? <button onClick={() => void floors.refetch()}>층 목록 다시 불러오기</button>
          : !floors.data || permission !== 'allowed' ? <p role="status">층 정보를 불러오는 중…</p>
          : floor ? <FloorEditor key={floor.id} floor={floor} />
          : id ? <p>등록된 층을 찾을 수 없습니다. <Link to="/shelf/layout">층 목록</Link></p>
          : <>
              <h2>층 등록</h2>
              <form onSubmit={(e) => { e.preventDefault(); if (zone.trim() && !create.isPending) create.mutate() }}>
                <fieldset disabled={create.isPending}>
                  <div className="placement-room">
                    <label>자료실<input required maxLength={30} value={zone} onChange={(e) => setZone(e.target.value)} placeholder="인문과학정보실" list="floor-zones" /></label>
                    <datalist id="floor-zones">{[...new Set(floors.data.map((f) => f.zone))].map((z) => <option key={z} value={z} />)}</datalist>
                    <label>층<input required type="number" min="0" max="2147483647" value={number} onChange={(e) => setNumber(e.target.value)} /></label>
                  </div>
                  {create.isError && <p role="alert">{isApiError(create.error) ? create.error.message : '층을 등록하지 못했습니다.'}</p>}
                  <button className="placement-save" disabled={!zone.trim() || !number}>층 등록</button>
                </fieldset>
              </form>
              <h2>등록된 층</h2>
              {floors.data.length === 0 && <p>아직 등록된 층이 없습니다.</p>}
              <ul className="floor-list">{floors.data.map((f) => <li key={f.id}><Link to={`/shelf/layout?id=${f.id}`}>
                {f.zone} · {f.floorNo}층 <span>배치 편집 ›</span>
              </Link></li>)}</ul>
            </>}
      </div>
    </Page>
  )
}
