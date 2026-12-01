import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { floorListOptions } from '@/api/shelfFloors'
import FloorSettingsDialog from './FloorSettingsDialog'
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
  const navigate = useNavigate()
  return (
    <Page title={floor ? `${floor.zone} · ${floor.floorNo}층 배치` : '층 관리'} onBack={back}>
      <div className="placement-editor">
        {permission === 'denied' ? <p>사서 계정으로 층을 관리할 수 있습니다.</p>
          : permission === 'failed' ? <button onClick={retry}>권한 다시 확인</button>
          : floors.isError ? <button onClick={() => void floors.refetch()}>층 목록 다시 불러오기</button>
          : !floors.data || permission !== 'allowed' ? <p role="status">층 정보를 불러오는 중…</p>
          : floor ? <FloorEditor key={floor.id} floor={floor} />
          : id ? <p>등록된 층을 찾을 수 없습니다. <Link to="/shelf/layout">층 목록</Link></p>
          : <FloorSettingsDialog onClose={() => navigate('/shelf', { replace: true })}
              onSaved={(saved) => navigate(saved ? `/shelf?${new URLSearchParams({ zone: saved.zone, floor: String(saved.floorNo) })}` : '/shelf', { replace: true })} />}
      </div>
    </Page>
  )
}
