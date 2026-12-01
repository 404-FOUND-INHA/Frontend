import type { DisposalDecisionResponse } from '@/types/disposal/decision'

// 폐기 확정 도서 목록의 검색과 표시 개수(순수 함수).

/** 처음에 보여 주는 권수. 더보기를 누를 때마다 이만큼 더 보여 준다. */
export const DISPOSED_VISIBLE_STEP = 30

/** 대소문자와 공백을 무시하고 비교한다. 청구기호(예: "005.74 김12ㄷ")를 띄어 쓰지 않아도 찾는다. */
const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, '')

/** 제목·청구기호·등록번호에 검색어가 들어 있는 도서. 검색어가 비면 전부다. */
export function searchDisposed(
  items: readonly DisposalDecisionResponse[],
  keyword: string,
): DisposalDecisionResponse[] {
  const needle = normalize(keyword)
  if (!needle) return [...items]
  return items.filter((item) =>
    [item.title, item.callNumber, item.registrationNo].some((field) => normalize(field).includes(needle)),
  )
}

/** 목록 위의 권수 문구 */
export function disposedCountText(total: number, matched: number, keyword: string): string {
  return keyword.trim() ? `검색 결과 ${matched}권 / 총 ${total}권` : `총 ${total}권`
}
