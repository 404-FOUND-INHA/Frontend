import type { ScanAnalysisResponse } from '@/types/scan/analysis'
import type { ScanRoomResponse, ScanSessionResponse } from '@/types/scan/api'
import type { ScanPermission } from '@/hooks/scan/useScanPermission'
import type { ShelfMarker } from '@/pages/shelf/shelfMapModel'
import { toDisplayDate } from '@/pages/scan/scanListView'
import { timeKey } from '@/utils/localDateTime'

// 홈 화면의 순수 로직. 알 수 없는 값(아직 산출되지 않았거나 받지 못한 값)은 0으로 쓰지 않고 null로 둔다.

/**
 * 홈의 기준 자료실. 서가 탭과 같이 가장 최근에 확정한 회차의 자료실을 우선하고,
 * 확정 이력이 없으면 진행 중 회차가 있는 첫 자료실, 그것도 없으면 첫 자료실이다. 자료실이 없으면 null.
 */
export function pickRoom(
  rooms: readonly ScanRoomResponse[],
  latestFinalized: ScanSessionResponse | null,
  openSessions: readonly ScanSessionResponse[],
): ScanRoomResponse | null {
  const byZone = (zone: string | null | undefined) => rooms.find((room) => room.zone === zone)
  return (
    byZone(latestFinalized?.zone) ??
    openSessions.map((session) => byZone(session.zone)).find((room) => room !== undefined) ??
    rooms[0] ??
    null
  )
}

/** 자료실의 확정 회차를 오래된 순으로. 확정 시각이 같으면 ID 순이다. */
export function finalizedRoomSessions(
  sessions: readonly ScanSessionResponse[],
  zone: string,
): ScanSessionResponse[] {
  const keyOf = (session: ScanSessionResponse) => timeKey(session.finalizedAt ?? '') ?? ''
  return sessions
    .filter((session) => session.status === 'COMPLETED' && session.zone === zone)
    .sort((a, b) => keyOf(a).localeCompare(keyOf(b)) || a.id - b.id)
}

/** 차트 축 이름. 회차명의 "2026년 1학기"를 "26년 1학기"로 줄이고, 형식이 다르면 확정일, 그것도 없으면 회차명이다. */
export function sessionShortLabel(session: Pick<ScanSessionResponse, 'sessionName' | 'finalizedAt'>): string {
  const match = /(\d{2})(\d{2})년\s*(\d)학기/.exec(session.sessionName)
  if (match) return `${match[2]}년 ${match[3]}학기`
  return toDisplayDate(session.finalizedAt) ?? session.sessionName
}

export type StatusCounts = Record<ShelfMarker, number | null>

/**
 * 회차의 상태별 권수.
 * - 정상·오배치·검토 필요: 자동 분석 결과. 분석 전(촬영 결과 수신 전)이거나 받지 못했으면 null
 * - 소재불명·폐기 검토: 확정할 때 산출된다. 확정 전이거나 받지 못했으면 null
 */
export function statusCounts({
  session,
  analysis,
  missing,
  disposal,
}: {
  session: Pick<ScanSessionResponse, 'status' | 'processingStage'>
  analysis: ScanAnalysisResponse | undefined
  missing: number | undefined
  disposal: number | undefined
}): StatusCounts {
  const analyzed = session.processingStage === 'ANALYSIS_DONE' && analysis !== undefined
  const finalized = session.status === 'COMPLETED'
  return {
    normal: analyzed ? analysis.counts.normal : null,
    misplaced: analyzed ? analysis.counts.misplaced : null,
    missing: finalized ? (missing ?? null) : null,
    reviewRequired: analyzed ? analysis.counts.reviewRequired : null,
    disposal: finalized ? (disposal ?? null) : null,
  }
}

const CREATE_NOTE: Record<Exclude<ScanPermission, 'allowed'>, string> = {
  checking: '권한을 확인하는 중이에요',
  denied: '새 점검은 사서만 만들 수 있어요',
  failed: '권한을 확인한 뒤 이용할 수 있어요',
}

/** "새 점검 시작하기"를 연결하지 않는 까닭. 사서로 확인했으면 null. 확인하지 못한 것은 권한 없음과 구분한다. */
export function createBlockedNote(permission: ScanPermission): string | null {
  return permission === 'allowed' ? null : CREATE_NOTE[permission]
}

/**
 * 회차 목록이 최신인가.
 * checking: 새 목록을 받는 중이다. failed: 새 목록을 받지 못했다(다시 시도하는 중에도 같다).
 */
export type SessionListState = 'current' | 'checking' | 'failed'

/** 목록 하나의 조회 상태 */
export interface SessionListQuery {
  /** 바뀌었을 수 있는데 아직 새로 받지 못했다. */
  invalidated: boolean
  /** 받아 둔 값이 있는 상태에서 마지막 조회가 실패했다. */
  refetchError: boolean
  fetching: boolean
}

export function sessionListState({ invalidated, refetchError, fetching }: SessionListQuery): SessionListState {
  if (refetchError) return 'failed'
  if (!invalidated) return 'current'
  return fetching ? 'checking' : 'failed'
}

export const LIST_NOTE: Record<Exclude<SessionListState, 'current'>, string> = {
  checking: '최신 점검 목록을 확인하는 중이에요',
  failed: '점검 목록을 새로 불러오지 못했어요',
}

/** 완료 전 회차의 상태별 개수 */
export interface OpenSessionCounts {
  inProgress: number
  review: number
}

export function countOpenSessions(sessions: readonly Pick<ScanSessionResponse, 'status'>[]): OpenSessionCounts {
  return {
    inProgress: sessions.filter((session) => session.status === 'IN_PROGRESS').length,
    review: sessions.filter((session) => session.status === 'REVIEW').length,
  }
}

/**
 * 홈 상단에 보일 것.
 * - progress: 진행 현황 카드. counts가 null이면 개수를 확인하지 못한 상태다(0이 아니다).
 * - empty: 회차가 하나도 없다. 신규 점검 안내 카드
 * - none: 완료 회차만 있다. 아무것도 보이지 않는다.
 */
export type HomeSummary =
  | { kind: 'progress'; state: 'current'; counts: OpenSessionCounts }
  | { kind: 'progress'; state: Exclude<SessionListState, 'current'>; counts: null }
  | { kind: 'empty' }
  | { kind: 'none' }

type SessionList = SessionListQuery & {
  sessions: readonly Pick<ScanSessionResponse, 'status'>[]
  /** 새로 받으려 하지만 연결이 없어 멈춰 있다(fetchStatus 'paused'). 이때 fetching은 false다. */
  paused: boolean
}

const unconfirmed = (state: Exclude<SessionListState, 'current'>): HomeSummary => ({ kind: 'progress', state, counts: null })

/** open: 진행 중(IN_PROGRESS·REVIEW) 회차 목록, completed: 확정한 회차 목록. 둘 다 전체 자료실이다. */
export function homeSummary(open: SessionList, completed: SessionList): HomeSummary {
  const openState = sessionListState(open)
  if (openState !== 'current') return unconfirmed(openState)
  if (open.sessions.length > 0) return { kind: 'progress', state: 'current', counts: countOpenSessions(open.sessions) }
  if (completed.sessions.length > 0) return { kind: 'none' }

  // 회차가 하나도 없다는 것은 두 목록을 모두 새로 확인한 뒤에만 말한다. 응답이 오는 순서에 기대지 않는다.
  const completedState = sessionListState(completed)
  if (completedState !== 'current') return unconfirmed(completedState)
  if (open.fetching || completed.fetching || open.paused || completed.paused) return unconfirmed('checking')
  return { kind: 'empty' }
}

/** 직전 회차와 최신 회차가 모두 확인된 경우만 증감을 표시한다. */
export function trendDelta(values: readonly (number | null)[]): string {
  const [previous, latest] = values.slice(-2)
  if (previous == null || latest == null) return '—'
  const delta = latest - previous
  if (delta === 0) return '동일'
  return (delta > 0 ? '+' : '−') + Math.abs(delta).toLocaleString('ko-KR') + '권'
}

/** 권수 표시. 알 수 없으면 대시 */
export function formatCount(value: number | null): string {
  return value === null ? '—' : String(value)
}
