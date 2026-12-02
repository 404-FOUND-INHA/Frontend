import { ApiError } from '@/api/ApiError'
import { getMisplacementDecision } from '@/api/misplacements'
import { isSessionNotFound } from '@/api/outcome'
import type { ReviewResult } from '@/types/scan/review'
import { assertReviewUnchanged } from './reviewPrecheck'

// 오배치 조치를 저장하기 직전의 확인. 화면을 연 뒤 검토가 바뀌었으면 다른 도서에 저장되지 않게 막고, 다른 사서가 이미
// 이동 완료로 저장했으면 덮어쓰지 않는다. 조회와 저장 사이에 바뀌는 경우까지 막지는 못한다.

export const MISPLACEMENT_DONE_CODE = 'CLIENT_MISPLACEMENT_DONE'
export const MISPLACEMENT_UNVERIFIED_CODE = 'CLIENT_MISPLACEMENT_UNVERIFIED'

const blocked = (code: string) =>
  new ApiError(0, { code, message: '오배치 조치 요청을 보내지 않았습니다.', errors: [] })

/** review는 사서 확정으로 오배치가 된 관측의 화면에 보인 검토 기록이다. 자동 판정이면 null */
export async function assertMisplacementSavable(
  sessionId: number,
  shelfId: number,
  observationId: number,
  review: ReviewResult | null,
): Promise<void> {
  if (review) await assertReviewUnchanged(sessionId, shelfId, observationId, review)
  let latest
  try {
    latest = await getMisplacementDecision(sessionId, observationId)
  } catch (error) {
    throw isSessionNotFound(error) ? error : blocked(MISPLACEMENT_UNVERIFIED_CODE)
  }
  if (latest?.effective) throw blocked(MISPLACEMENT_DONE_CODE)
}
