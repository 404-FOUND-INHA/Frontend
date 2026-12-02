import { ApiError } from '@/api/ApiError'
import { isSessionNotFound } from '@/api/outcome'
import { getScanReviews } from '@/api/scanReviews'
import type { ReviewResult } from '@/types/scan/review'
import { MAX_PAGE_SIZE } from './fetchAllPages'

// 검토를 저장·취소하기 직전의 확인. 입력을 받은 뒤 다른 사서가 같은 관측의 검토를 바꿨으면 덮어쓰거나 지우지 않는다.
// Backend에 버전 검사가 없어, 조회와 변경 요청 사이에 바뀌는 경우까지 막지는 못한다.

export const REVIEW_STALE_CODE = 'CLIENT_REVIEW_CHANGED'
export const REVIEW_UNVERIFIED_CODE = 'CLIENT_REVIEW_UNVERIFIED'
export const REVIEW_ABANDONED_CODE = 'CLIENT_REVIEW_ABANDONED'

/** 요청을 보내지 않고 막은 실패(status 0) */
export const reviewBlocked = (code: string) =>
  new ApiError(0, { code, message: '검토 변경 요청을 보내지 않았습니다.', errors: [] })

/** 검토 기록이 같은지 비교하는 값. 확정 도서의 서명 같은 도서 원장의 값은 검토의 변경이 아니라 뺀다. */
export const reviewKey = (review: ReviewResult | null) =>
  review
    ? JSON.stringify([
        review.reviewId,
        review.action,
        review.finalStatus,
        review.finalBook?.bookId ?? null,
        review.comment,
        review.reviewerId,
        // 저장 응답과 조회 응답의 시각은 소수 자릿수가 다를 수 있어 밀리초까지만 비교한다.
        review.reviewedAt?.slice(0, 23),
      ])
    : 'none'

/** 서버에서 지금의 검토 기록을 받는다. 관측 한 건의 조회 API가 없어 서가의 검토 목록에서 찾는다. */
async function fetchReview(sessionId: number, shelfId: number, observationId: number): Promise<ReviewResult | null> {
  for (let page = 0; ; page += 1) {
    const { items } = await getScanReviews(sessionId, { shelfId, page, size: MAX_PAGE_SIZE })
    const found = items.content.find((item) => item.observationId === observationId)
    if (found) return found.review
    if (page + 1 >= items.totalPages) throw new Error('검토 목록에 관측이 없습니다')
  }
}

/** 지금의 검토 기록이 expected(입력을 받을 때의 기록)와 같아야 통과한다. 확인하지 못해도 막는다. */
export async function assertReviewUnchanged(
  sessionId: number,
  shelfId: number,
  observationId: number,
  expected: ReviewResult | null,
): Promise<void> {
  let latest: ReviewResult | null
  try {
    latest = await fetchReview(sessionId, shelfId, observationId)
  } catch (error) {
    // 없어진 회차는 그대로 알려 회차 화면을 갱신하게 한다.
    throw isSessionNotFound(error) ? error : reviewBlocked(REVIEW_UNVERIFIED_CODE)
  }
  if (reviewKey(latest) !== reviewKey(expected)) throw reviewBlocked(REVIEW_STALE_CODE)
}
