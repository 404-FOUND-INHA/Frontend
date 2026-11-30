import { useEffect, useRef, useState } from 'react'
import { useIsMutating } from '@tanstack/react-query'
import { scanKeys } from '@/hooks/scan/queryKeys'
import { useDeleteScanSession, type RemovalAction } from '@/hooks/scan/useDeleteScanSession'
import { useScanPermission } from '@/hooks/scan/useScanPermission'
import type { ScanSessionResponse } from '@/types/scan/api'
import ScanDeleteDialog from './ScanDeleteDialog'
import ScanPermissionNotice from './ScanPermissionNotice'
import { getRemovalView } from './scanDeleteView'
import './scanDetail.css'
import './scanDelete.css'

/**
 * 회차 상세 맨 아래의 삭제 영역. 확정 전 회차를 사서만 삭제할 수 있다.
 * 확정된 회차에도 직전 시도의 안내(삭제 거절 등)를 보여 주어야 해서 상태와 무관하게 렌더링한다.
 */
export default function ScanDeleteSection({ session }: { session: Pick<ScanSessionResponse, 'id' | 'sessionName' | 'status'> }) {
  const access = useScanPermission()
  const removal = useDeleteScanSession(session.id)
  const finalizing = useIsMutating({ mutationKey: scanKeys.finalize(session.id), exact: true }) > 0
  const [open, setOpen] = useState(false)

  const view = getRemovalView({ status: session.status, permission: access.permission, latest: removal.latest, finalizing })
  // 검토 중 회차의 권한 확인 실패 안내는 확정 영역이 보여 준다.
  const permissionFailed = access.permission === 'failed' && session.status === 'IN_PROGRESS'

  // 삭제 버튼이 없어지면(권한 변화, 확정 등) 열림 상태도 지운다. 버튼이 다시 생겨도 눌러야 열린다.
  if (open && !view.button) setOpen(false)

  const recheckRef = useRef<HTMLButtonElement>(null)
  const focusRecheck = useRef(false) // 결과를 알 수 없어 "다시 확인"으로 초점을 옮겨야 하는가
  // 모달이 닫히고 버튼이 그려진 뒤에 옮긴다. 열린 모달 밖에는 초점을 둘 수 없다.
  useEffect(() => {
    const button = recheckRef.current
    if (!focusRecheck.current || open || !button) return
    focusRecheck.current = false
    // 확인을 기다리는 사이 사용자가 다른 곳으로 옮긴 초점은 가져오지 않는다.
    const current = document.activeElement
    if (!current || current === document.body || current.matches(':disabled')) button.focus()
  })

  // 삭제 뒤의 목록 이동은 화면(useRemovalRedirect)이, 캐시 정리는 mutation이 맡는다. 여기서는 모달과 초점만 다룬다.
  const run = (action: RemovalAction) =>
    removal.run(action, {
      onSettled: (outcome) => {
        focusRecheck.current = outcome === 'unverified'
        setOpen(false)
      },
    })

  if (!view.button && !view.notice && !permissionFailed) return null

  return (
    <div className="scan-delete">
      {view.notice && (
        <div className="scan-detail-notice" role="alert">
          <span>{view.notice}</span>
          {view.canRecheck && (
            <button
              ref={recheckRef}
              type="button"
              className="scan-detail-btn"
              disabled={view.pending}
              onClick={() => run('check')}
            >
              다시 확인
            </button>
          )}
        </div>
      )}
      {permissionFailed && <ScanPermissionNotice busy={access.busy} onRetry={access.retry} />}
      {view.button && (
        <button type="button" className="scan-delete-btn" disabled={view.button.disabled} onClick={() => setOpen(true)}>
          {view.button.label}
        </button>
      )}
      {open && view.button && (
        <ScanDeleteDialog
          sessionName={session.sessionName}
          pending={view.pending}
          canConfirm={!view.button.disabled}
          onCancel={() => setOpen(false)}
          onConfirm={() => run('delete')}
        />
      )}
    </div>
  )
}
