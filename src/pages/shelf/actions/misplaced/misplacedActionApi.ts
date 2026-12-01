import { apiMode } from '@/config/env'
import { simulateLatency } from '@/api/scanSessions'
import { SEED_LIBRARIAN } from '@/mocks/scan/seedReview'
import { getScanStore } from '@/mocks/scan/store'
import { seoulDateTime } from '@/utils/seoulTime'

// 임시: 오배치 조치의 Backend API가 준비되기 전의 Mock 처리. API 계약이 정해지면 이 파일의 타입과 두 함수를 실제
// 호출로 바꾼다. 조치 기록은 자동 분석 결과, 도서 위치, 회차 확정 조건과 따로 두며 어느 것도 바꾸지 않는다. 서가
// 화면은 이 기록으로 조치를 마친 도서를 정상으로 보여 줄 뿐이고, 도서를 다른 서가로 옮기지 않는다.
// 앱이 열려 있는 동안만 메모리에 있다. http 모드에서는 저장하지 않으며, 없는 API를 부르거나 Mock으로 대신하지 않는다.

/**
 * MVP의 조치 결과는 하나다: 사서가 도서를 정상 배치 서가로 옮기고 정상으로 처리한다(이동 완료). 임시 값이며 최종
 * enum은 Backend API 계약을 따른다.
 */
export type MisplacedActionResult = 'MOVED'

export const MISPLACED_CHOICE = {
  value: 'MOVED' as const satisfies MisplacedActionResult,
  label: '정상으로 처리하기',
  description: '도서를 정상 배치 서가로 이동했습니다.',
}

/** 조치 대상. 사서가 다른 도서로 확정하거나 검토를 다시 만들면 다른 대상이다. */
export interface MisplacedActionTarget {
  sessionId: number
  /** 도서를 발견한 서가 */
  shelfId: number
  observationId: number
  bookId: number
  /** 사서 확정으로 오배치가 된 관측의 검토 ID. 자동 판정이면 null */
  reviewId: number | null
}

export interface MisplacedActionInput {
  result: MisplacedActionResult
  memo: string | null
}

export interface MisplacedActionRecord extends MisplacedActionTarget, MisplacedActionInput {
  /** 조치할 때의 정상 배치 서가 */
  expectedShelfCode: string
  decidedByName: string
  savedAt: string
}

export const NO_EXPECTED_SHELF_TEXT = '정상 배치 서가를 확인할 수 없어 조치를 완료할 수 없습니다.'

export const isMisplacedActionSupported = () => apiMode() !== 'http'

const records = new Map<string, MisplacedActionRecord>()

const recordKey = ({ sessionId, observationId, bookId, reviewId }: MisplacedActionTarget) =>
  `${sessionId}:${observationId}:${bookId}:${reviewId}`

export const misplacedActionsKey = (sessionId: number) => ['scan', 'misplacedActionMock', sessionId] as const

export function resetMisplacedActions(): void {
  records.clear()
}

/** 회차의 조치 기록. 지원하지 않는 모드에서는 기록이 없다. */
export async function getMisplacedActions(sessionId: number): Promise<MisplacedActionRecord[]> {
  if (!isMisplacedActionSupported()) return []
  await simulateLatency()
  return [...records.values()].filter((record) => record.sessionId === sessionId)
}

export async function saveMisplacedAction(
  target: MisplacedActionTarget,
  { result, memo }: MisplacedActionInput,
): Promise<MisplacedActionRecord> {
  if (!isMisplacedActionSupported()) throw new Error('오배치 조치 저장은 아직 지원되지 않습니다.')
  await simulateLatency()
  const expected = getScanStore().getBook(target.bookId).expectedShelf
  if (!expected) throw new Error(NO_EXPECTED_SHELF_TEXT)
  const record: MisplacedActionRecord = {
    ...target,
    result,
    memo: memo?.trim() || null,
    expectedShelfCode: expected.shelfCode,
    decidedByName: SEED_LIBRARIAN.name,
    savedAt: seoulDateTime(Date.now()),
  }
  records.set(recordKey(target), record)
  return record
}
