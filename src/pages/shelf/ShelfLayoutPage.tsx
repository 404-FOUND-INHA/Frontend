import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { floorListOptions } from '@/api/shelfFloors'
import { formatRoomName } from '@/pages/scan/scanCreateForm'
import FloorSettingsDialog from './FloorSettingsDialog'
import Page from '@/components/common/Page'
import { useScanPermission } from '@/hooks/scan/useScanPermission'
import { useBack } from '@/pages/me/useBack'
import FloorEditor, { LayoutDraft } from './FloorEditor'
import './shelfLayoutForm.css'

export default function ShelfLayoutPage() {
  const back = useBack('/shelf')
  const { permission, retry } = useScanPermission()
  const floors = useQuery({ ...floorListOptions, enabled: permission === 'allowed' })
  const [params] = useSearchParams()
  const id = params.get('id')
  const creating = params.has('new')
  const floor = floors.data?.find((f) => String(f.id) === id)
  const navigate = useNavigate()
  return (
    <Page title={creating ? '새 자료실 배치' : floor ? `${formatRoomName(floor)} 서가 배치` : '자료실 관리'} onBack={back}>
      <div className="placement-editor">
        {permission === 'denied' ? <p>사서 계정으로 자료실을 관리할 수 있습니다.</p>
          : permission === 'failed' ? <button onClick={retry}>권한 다시 확인</button>
          : permission !== 'allowed' ? <p role="status">권한을 확인하는 중…</p>
          : creating ? <LayoutDraft key="new" />
          : floors.isError ? <button onClick={() => void floors.refetch()}>자료실 목록 다시 불러오기</button>
          : !floors.data ? <p role="status">자료실 정보를 불러오는 중…</p>
          : floor ? <FloorEditor key={floor.id} floor={floor} />
          : id ? <p>등록된 자료실을 찾을 수 없습니다. <Link to="/shelf/layout">자료실 목록</Link></p>
          : <FloorSettingsDialog onClose={() => navigate('/shelf', { replace: true })}
              onDeleted={() => navigate('/shelf', { replace: true })} />}
      </div>
    </Page>
  )
}
