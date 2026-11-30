import { isApiError } from '@/api/ApiError'
import { isForbidden } from '@/api/outcome'
import { SCAN_SESSION_HAS_DEPENDENT_RESULTS_CODE, SCAN_SESSION_NOT_DELETABLE_CODE } from '@/api/scanSessionCodes'
import { describeBlocked } from '@/hooks/scan/mutationGuard'
import { isRemoved, type RemovalAction, type RemovalOutcome, type RemovedSession } from '@/hooks/scan/useDeleteScanSession'
import type { ScanPermission } from '@/hooks/scan/useScanPermission'
import type { ScanSessionStatus } from '@/types/scan/api'

// 회차 삭제 영역의 표시 규칙(순수 함수와 문구)

export const DELETE_DIALOG_TEXT = {
  title: '점검 회차를 삭제하시겠습니까?',
  body: '이 회차의 점검 기록과 자동 분석 및 검토 결과가 함께 삭제됩니다. 삭제한 회차는 복구할 수 없습니다.',
} as const

export const DELETE_TEXT = {
  forbidden: '회차를 삭제할 권한이 없습니다. 점검 회차는 사서만 삭제할 수 있습니다.',
  notDeletable: '확정된 회차는 삭제할 수 없습니다.',
  dependent: '연결된 점검 결과가 있어 삭제할 수 없습니다.',
  generic: '회차를 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  remains:
    '삭제 요청의 결과를 확인하지 못했지만 지금은 회차가 남아 있습니다. 앞선 요청이 늦게 처리될 수 있으니 상태를 확인한 뒤 필요하면 다시 삭제해 주세요.',
  unverified: '삭제됐는지 확인할 수 없습니다. 연결을 확인한 뒤 다시 확인해 주세요.',
} as const

/** 삭제 실패 안내. Backend 메시지 원문은 쓰지 않는다. */
export function describeDeleteError(error: unknown): string {
  const blocked = describeBlocked(error)
  if (blocked) return blocked
  if (isForbidden(error)) return DELETE_TEXT.forbidden
  const code = isApiError(error) ? error.code : undefined
  if (code === SCAN_SESSION_NOT_DELETABLE_CODE) return DELETE_TEXT.notDeletable
  if (code === SCAN_SESSION_HAS_DEPENDENT_RESULTS_CODE) return DELETE_TEXT.dependent
  return DELETE_TEXT.generic
}

/** 마지막 삭제(또는 확인) 시도 */
export interface RemovalAttempt {
  status: 'idle' | 'pending' | 'success' | 'error'
  action: RemovalAction | undefined
  outcome: RemovalOutcome | undefined
  error: unknown
}

export interface RemovalView {
  /** 삭제 버튼. 사서가 확정 전 회차를 볼 때만 있다. */
  button: { label: string; disabled: boolean } | null
  /** 삭제나 확인이 진행 중 */
  pending: boolean
  notice: string | null
  /** 삭제 여부를 몰라 다시 확인이 필요하다. 확인하기 전에는 다시 삭제할 수 없다. */
  canRecheck: boolean
}

export function getRemovalView({
  status,
  permission,
  latest,
  finalizing,
}: {
  status: ScanSessionStatus
  permission: ScanPermission
  latest: RemovalAttempt | undefined
  /** 이 회차의 확정 요청이 진행 중 */
  finalizing: boolean
}): RemovalView {
  const pending = latest?.status === 'pending'
  const unverified = latest?.status === 'success' && latest.outcome === 'unverified'
  const removed = latest?.status === 'success' && isRemoved(latest.outcome)
  const notice =
    latest?.status === 'error'
      ? describeDeleteError(latest.error)
      : unverified
        ? DELETE_TEXT.unverified
        : latest?.status === 'success' && latest.outcome === 'remains'
          ? DELETE_TEXT.remains
          : null
  const label = !pending ? '점검 회차 삭제' : latest?.action === 'check' ? '확인 중…' : '삭제 중…'
  return {
    button:
      permission === 'allowed' && status !== 'COMPLETED' && !removed
        ? { label, disabled: pending || unverified || finalizing }
        : null,
    pending,
    notice,
    canRecheck: unverified,
  }
}

/** 목록 화면에 전달하는 "회차가 없어졌다"는 알림. 라우터 state에 담긴다. */
export interface RemovedNotice {
  removed: { outcome: 'deleted' | 'gone'; sessionName: string }
}

/** 목록으로 옮길 때 담을 알림. 회차명을 모르면 알림 없이 옮긴다. */
export function removedState({ outcome, sessionName }: RemovedSession): RemovedNotice | null {
  return sessionName === undefined ? null : { removed: { outcome, sessionName } }
}

export function removedNoticeText(state: unknown): string | null {
  const removed = (state as Partial<RemovedNotice> | null)?.removed
  if (!removed || typeof removed.sessionName !== 'string') return null
  if (removed.outcome === 'deleted') return `‘${removed.sessionName}’ 회차를 삭제했습니다.`
  // 이 화면의 요청으로 삭제됐다고 단정하지 않는다.
  if (removed.outcome === 'gone') return `‘${removed.sessionName}’ 회차는 더 이상 존재하지 않습니다.`
  return null
}
