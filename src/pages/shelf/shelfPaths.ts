import { scanPaths } from '@/pages/scan/scanPaths'

// 서가 배치도와 서가 상세의 경로. 상세는 배치도에서 쓰던 기준 회차를 주소에 담아, 그사이 새 회차가 확정돼도 바뀌지 않는다.

export function roomParams(room: { zone: string; floorNo: number | null }) {
  return new URLSearchParams({ zone: room.zone, floor: String(room.floorNo ?? '') })
}

export const shelfPaths = {
  map: (zone?: string) => (zone ? `/shelf?zone=${encodeURIComponent(zone)}` : '/shelf'),
  /** 서가 탭의 상세. 기준 회차가 없으면 sessionId를 생략하고, 상세가 자료실의 최근 확정 회차를 정한다. */
  detail: (shelfId: number, sessionId: number | null = null) =>
    sessionId === null ? `/shelf/${shelfId}` : `/shelf/${shelfId}?session=${sessionId}`,
  /** 폐기 후보 세부 근거. 회차에서 평가한 도서의 점수와 근거를 본다. */
  disposalEvidence: (sessionId: number, bookId: number) => `/shelf/evidence/${sessionId}/${bookId}`,
  /** 회차 배치도의 상세 */
  sessionDetail: (sessionId: number, shelfId: number) => `${scanPaths.shelfMap(sessionId)}/${shelfId}`,
}

/** 주소로 직접 들어온 회차 서가 상세에서 돌아갈 곳. 회차를 알 수 없거나 없는 회차면 점검 목록이다. */
export const sessionDetailBackPath = (sessionId: number | null, notFound: boolean) =>
  sessionId === null || notFound ? scanPaths.list : scanPaths.shelfMap(sessionId)

// 배치도에서 들어왔으면 상세의 뒤로가기가 이전 배치도로 돌아간다.
export const FROM_MAP_STATE = { fromMap: true } as const

export function isFromMap(state: unknown): boolean {
  return typeof state === 'object' && state !== null && (state as { fromMap?: unknown }).fromMap === true
}

/** 서가 상세에 들어가면서 고를 대상: 관측 도서, 소재불명 후보, 폐기 검토 후보 도서 */
export type DetailFocus =
  | { kind: 'observation'; observationId: number }
  | { kind: 'missing'; candidateId: number }
  | { kind: 'disposal'; bookId: number }

const FOCUS_ID = { observation: 'observationId', missing: 'candidateId', disposal: 'bookId' } as const

/** 이동 기록에 담긴 선택 대상. 없거나 알 수 없는 형식이면 null이다. */
export function focusFrom(state: unknown): DetailFocus | null {
  const focus = (state as { focus?: Record<string, unknown> } | null | undefined)?.focus
  if (!focus || typeof focus.kind !== 'string' || !Object.hasOwn(FOCUS_ID, focus.kind)) return null
  const id = focus[FOCUS_ID[focus.kind as DetailFocus['kind']]]
  return Number.isSafeInteger(id) ? (focus as unknown as DetailFocus) : null
}
