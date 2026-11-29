import { ERROR_CODE, isApiError } from '@/api/ApiError'
import type { LibrarianRequestDecision, UserResponse, UserRole } from '@/types/auth'

// 마이페이지·사서 승인 요청 화면의 문구와 표시 규칙(순수 함수)

export const ROLE_LABEL: Record<UserRole, string> = {
  LIBRARIAN: '사서',
  STUDENT_WORKER: '근로생',
}

/** LocalDateTime(또는 날짜)을 2026.11.29 형식으로. 형식이 다르면 null */
export function formatDate(value: string | null): string | null {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return match ? `${match[1]}.${match[2]}.${match[3]}` : null
}

export interface RequestStatusView {
  tone: 'pending' | 'rejected'
  title: string
  desc: string
}

/** 내 사서 권한 신청 상태. 신청하지 않았거나 이미 사서면 보여 줄 것이 없다. */
export function requestStatusView(user: Pick<UserResponse, 'role' | 'librarianRequestStatus' | 'librarianRequestedAt'>): RequestStatusView | null {
  if (user.role === 'LIBRARIAN') return null
  const requested = formatDate(user.librarianRequestedAt)
  switch (user.librarianRequestStatus) {
    case 'PENDING':
      return {
        tone: 'pending',
        title: '사서 권한 승인 대기 중',
        desc: `${requested ? `${requested}에 신청했어요. ` : ''}사서가 승인하면 다시 로그인했을 때 사서 권한이 적용돼요.`,
      }
    case 'REJECTED':
      return {
        tone: 'rejected',
        title: '사서 권한 신청이 반려됐어요',
        desc: '근로생 권한으로 계속 이용할 수 있어요. 궁금한 점은 담당 사서에게 문의해 주세요.',
      }
    default:
      return null
  }
}

export const DECISION_TEXT: Record<LibrarianRequestDecision, { title: string; confirm: string; desc: (name: string) => string }> = {
  APPROVE: {
    title: '사서 권한 승인',
    confirm: '승인',
    desc: (name) => `${name} 님을 사서로 승인할까요? 승인하면 기준 설정 변경, 폐기 조치 등 사서 기능을 모두 쓸 수 있어요.`,
  },
  REJECT: {
    title: '사서 권한 반려',
    confirm: '반려',
    desc: (name) => `${name} 님의 사서 권한 신청을 반려할까요? 근로생 권한은 그대로 유지돼요.`,
  },
}

/** 처리 완료 안내 */
export function reviewDoneText(name: string, decision: LibrarianRequestDecision): string {
  return decision === 'APPROVE' ? `${name} 님을 사서로 승인했어요.` : `${name} 님의 신청을 반려했어요.`
}

export const REVIEW_ERROR_TEXT = {
  alreadyHandled: '이미 처리됐거나 탈퇴한 사용자의 신청이에요. 목록을 새로 불러왔어요.',
  conflict: '다른 사서가 같은 신청을 처리하고 있어요. 목록을 확인한 뒤 다시 시도해 주세요.',
  forbidden: '사서만 신청을 처리할 수 있어요.',
  network: '서버에 연결할 수 없어요. 네트워크를 확인한 뒤 다시 시도해 주세요.',
  generic: '요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.',
} as const

export function reviewErrorText(error: unknown): string {
  if (!isApiError(error)) return REVIEW_ERROR_TEXT.network
  switch (error.code) {
    case ERROR_CODE.LIBRARIAN_REQUEST_NOT_PENDING:
    case ERROR_CODE.USER_NOT_FOUND:
      return REVIEW_ERROR_TEXT.alreadyHandled
    case ERROR_CODE.CONCURRENT_UPDATE:
      return REVIEW_ERROR_TEXT.conflict
    case ERROR_CODE.FORBIDDEN:
      return REVIEW_ERROR_TEXT.forbidden
    default:
      return REVIEW_ERROR_TEXT.generic
  }
}

/** 목록 조회 실패 문구. 권한이 없으면(역할이 바뀐 직후 등) 다시 시도해도 소용없으므로 따로 안내한다. */
export function isForbidden(error: unknown): boolean {
  return isApiError(error) && (error.status === 403 || error.code === ERROR_CODE.FORBIDDEN)
}
