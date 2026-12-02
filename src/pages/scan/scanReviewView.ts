import { onlineManager } from '@tanstack/react-query'
import { ERROR_CODE, isApiError } from '@/api/ApiError'
import { isForbidden, isOutcomeUnknown } from '@/api/outcome'
import { isRequestableId } from '@/hooks/scan/queryKeys'
import type { ScanSessionStatus } from '@/types/scan/api'
import type { ActionSummary } from '@/types/scan/review'
import { describeBlocked } from '@/hooks/scan/mutationGuard'

// 회차 상세의 1차 사서 조치 현황과 회차 확정 영역의 표시 규칙(순수 함수와 문구). 화면 컴포넌트에서 분리해 단위 테스트한다.

/** 결과를 수신해 조치 대상이 정해진 회차에서만 조치 현황을 보여 주고 조회한다. */
export function showsReview(status: ScanSessionStatus): boolean {
  return status === 'REVIEW' || status === 'COMPLETED'
}

/** useActionSummary 결과 중 판정에 필요한 값만 */
export interface ActionQuerySnapshot {
  isPending: boolean
  isError: boolean
  isFetching: boolean
  error: unknown
  data: ActionSummary | undefined
}

export type ActionViewState = { busy: boolean } & (
  | { body: 'loading' | 'error' }
  | { body: 'result'; summary: ActionSummary; refreshError: boolean }
)

export function getActionViewState(s: ActionQuerySnapshot): ActionViewState {
  const busy = s.isFetching
  // 회차가 없다는 명시적인 응답은 캐시가 있어도 이전 결과를 보여 주지 않는다. (분석 결과와 같은 정책)
  const sessionMissing =
    s.isError && isApiError(s.error) && s.error.status === 404 && s.error.code === ERROR_CODE.SCAN_SESSION_NOT_FOUND
  if (sessionMissing) return { body: 'error', busy }
  if (!s.data) return { body: s.isPending ? 'loading' : 'error', busy }
  return { body: 'result', busy, summary: s.data, refreshError: s.isError }
}

/** 진행 막대의 채움 비율(0~100). 대상이 없으면 막대를 그리지 않으므로 호출하지 않는다. */
export function progressPercent(done: number, total: number): number {
  return total > 0 ? (done / total) * 100 : 0
}

/** 아직 조치하지 않은 도서 수. 검토 필요와 오배치는 겹치지 않는다. */
export const remainingActions = ({ review, misplaced }: ActionSummary) => review.remaining + misplaced.remaining

/** 다시 시도. 유효하지 않은 ID는 요청하지 않고, 조회 중에 다시 눌러도 요청이 중복되지 않는다. */
export function retryActionSummary(
  sessionId: number,
  refetch: (options: { cancelRefetch: boolean }) => Promise<unknown>,
): void {
  if (isRequestableId(sessionId)) void refetch({ cancelRefetch: false })
}

export const FINALIZE_GUIDE = {
  /** 조치 현황을 아직 모르거나 마지막 조회가 실패한 상태 */
  unknown: '조치 현황을 확인한 뒤 회차를 확정할 수 있습니다.',
  done: '모든 1차 조치가 완료되었습니다.',
  empty: '조치할 도서가 없어 바로 확정할 수 있습니다.',
  /** 남은 조치가 없는데 서버가 확정할 수 없다고 한다. */
  blocked: '지금은 확정할 수 없는 상태입니다. 회차 상태를 확인해 주세요.',
  remaining: ({ review, misplaced }: ActionSummary) =>
    `${[review.remaining > 0 && `검토 필요 ${review.remaining}권`, misplaced.remaining > 0 && `오배치 ${misplaced.remaining}권`]
      .filter(Boolean)
      .join(', ')}의 조치를 마치면 회차를 확정할 수 있습니다.`,
}

export interface FinalizeState {
  /** 확정을 시작할 수 있는가 (본문의 확정 버튼과 모달의 확정 버튼이 함께 쓴다) */
  enabled: boolean
  guide: string
}

/**
 * 확정 가능 여부는 서버의 finalizable을 따른다. 여기서는 그 값이 최신인지(성공한 조회, 갱신 중 아님)와 REVIEW 회차인지,
 * 진행 중인 확정 요청이 없는지만 확인한다.
 */
export function getFinalizeState(input: {
  status: ScanSessionStatus
  actions: ActionViewState
  /** 이 회차의 확정 요청이 진행 중인가 */
  submitting: boolean
}): FinalizeState {
  const { status, actions, submitting } = input
  if (actions.body !== 'result' || actions.refreshError) return { enabled: false, guide: FINALIZE_GUIDE.unknown }

  const { summary } = actions
  const guide = summary.finalizable
    ? summary.review.total + summary.misplaced.total === 0
      ? FINALIZE_GUIDE.empty
      : FINALIZE_GUIDE.done
    : remainingActions(summary) > 0
      ? FINALIZE_GUIDE.remaining(summary)
      : FINALIZE_GUIDE.blocked
  return { enabled: status === 'REVIEW' && !actions.busy && !submitting && summary.finalizable, guide }
}

/**
 * 확정 요청을 한 번만 보낸다. 진행 상태(isPending)는 다음 렌더에 반영되므로, 같은 틱의 연타는 잠금으로 막는다.
 * 오프라인이면 보내지 않는다. TanStack Query는 오프라인의 mutation을 보관했다가 연결이 돌아오면 실행하는데,
 * 확정은 되돌릴 수 없으므로 연결된 상태에서 사용자가 다시 선택해야 한다. 연결 확인과 mutate 사이에는 await를 두지 않는다.
 */
export function requestFinalize(
  lock: { current: boolean },
  enabled: boolean,
  mutate: (options: { onSettled: () => void }) => void,
  onOffline: () => void,
): void {
  if (!enabled || lock.current) return
  if (!onlineManager.isOnline()) {
    onOffline()
    return
  }
  lock.current = true
  mutate({
    onSettled: () => {
      lock.current = false
    },
  })
}

/** Esc 등의 닫기 요청. 열림 상태는 화면이 관리하므로 기본 동작은 막고, 처리 중이 아닐 때만 닫는다. */
export function handleDialogCancel(event: { preventDefault(): void }, pending: boolean, onClose: () => void): void {
  event.preventDefault()
  if (!pending) onClose()
}

/**
 * 대화상자가 실제로 닫힌 뒤. 브라우저는 cancel을 막아도 Esc를 거듭 누르면 닫을 수 있으므로, 처리 중이면 다시 연다.
 * 이미 다시 열린 상태에서 늦게 도착한 이벤트는 무시한다.
 */
export function handleDialogClose(
  dialog: { open: boolean; showModal(): void },
  pending: boolean,
  onClose: () => void,
): void {
  if (dialog.open) return
  if (pending) dialog.showModal()
  else onClose()
}

export const FINALIZE_ERROR_TEXT = {
  offline: '네트워크 연결을 확인한 후 다시 시도해 주세요.',
  incomplete: '검토가 끝나지 않은 도서가 있어 확정할 수 없습니다.',
  misplacementIncomplete: '정상 배치 서가로 이동 완료되지 않은 오배치 도서가 있어 확정할 수 없습니다.',
  notFinalizable: '이미 확정되었거나 확정할 수 없는 상태의 회차입니다.',
  notFound: '장서점검 회차를 찾을 수 없습니다.',
  generic: '회차를 확정하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  unknown: '확정 요청의 결과를 확인하지 못했습니다. 회차 상태를 확인한 뒤 다시 시도해 주세요.',
  forbidden: '회차를 확정할 권한이 없습니다. 회차 확정은 사서만 할 수 있습니다.',
} as const

/** 확정 실패 안내. Backend 메시지 원문은 쓰지 않는다. */
export function describeFinalizeError(error: unknown): string {
  const blocked = describeBlocked(error)
  if (blocked) return blocked
  if (isOutcomeUnknown(error)) return FINALIZE_ERROR_TEXT.unknown
  if (isForbidden(error)) return FINALIZE_ERROR_TEXT.forbidden
  const code = isApiError(error) ? error.code : undefined
  if (code === ERROR_CODE.SCAN_REVIEW_INCOMPLETE) return FINALIZE_ERROR_TEXT.incomplete
  if (code === ERROR_CODE.SCAN_MISPLACEMENT_INCOMPLETE) return FINALIZE_ERROR_TEXT.misplacementIncomplete
  if (code === ERROR_CODE.SCAN_SESSION_NOT_FINALIZABLE) return FINALIZE_ERROR_TEXT.notFinalizable
  if (code === ERROR_CODE.SCAN_SESSION_NOT_FOUND) return FINALIZE_ERROR_TEXT.notFound
  return FINALIZE_ERROR_TEXT.generic
}
