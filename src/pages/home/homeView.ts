import type { ScanAnalysisResponse } from '@/types/scan/analysis'
import type { ScanRoomResponse, ScanSessionResponse } from '@/types/scan/api'
import type { ShelfMarker } from '@/pages/shelf/shelfMapModel'
import { scanPaths } from '@/pages/scan/scanPaths'
import { toDisplayDate } from '@/pages/scan/scanListView'
import { timeKey } from '@/utils/localDateTime'

// 홈 화면의 순수 로직. 알 수 없는 값(아직 산출되지 않았거나 받지 못한 값)은 0으로 쓰지 않고 null로 둔다.

export const TREND_SESSION_COUNT = 3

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

/** 자료실의 기준 회차: 진행 중 회차가 있으면 그 회차, 없으면 최근 확정 회차. 둘 다 없으면 null */
export function pickHeroSession(
  zone: string,
  openSessions: readonly ScanSessionResponse[],
  latestFinalizedInRoom: ScanSessionResponse | null,
): ScanSessionResponse | null {
  return openSessions.find((session) => session.zone === zone) ?? latestFinalizedInRoom
}

/** 자료실의 확정 회차 중 최근 n개를 오래된 순으로. 확정 시각이 같으면 ID 순이다. */
export function recentFinalizedSessions(
  sessions: readonly ScanSessionResponse[],
  zone: string,
  count: number = TREND_SESSION_COUNT,
): ScanSessionResponse[] {
  const keyOf = (session: ScanSessionResponse) => timeKey(session.finalizedAt ?? '') ?? ''
  return sessions
    .filter((session) => session.status === 'COMPLETED' && session.zone === zone)
    .sort((a, b) => keyOf(a).localeCompare(keyOf(b)) || a.id - b.id)
    .slice(-count)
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

export interface HeroAction {
  label: string
  to: string
}

/** 기준 회차에 맞는 바로가기. 회차가 없으면 새 점검을 시작한다. remaining은 미처리 검토 건수(모르면 undefined) */
export function heroAction(session: Pick<ScanSessionResponse, 'id' | 'status'> | null, remaining?: number): HeroAction {
  if (!session) return { label: '새 점검 시작하기', to: scanPaths.create }
  const to = scanPaths.detail(session.id)
  switch (session.status) {
    case 'IN_PROGRESS':
      return { label: '점검 진행 상황 보기', to }
    case 'REVIEW':
      if (remaining === undefined) return { label: '검토 이어하기', to }
      return remaining > 0 ? { label: `검토 이어하기 · 미처리 ${remaining}건`, to } : { label: '검토 완료 · 회차 확정하기', to }
    case 'COMPLETED':
      return { label: '점검 결과 보기', to }
  }
}

/** 이상 장서(정상이 아닌 상태)의 차트 표시 순서. 위에서 아래로 쌓는다. */
export const ISSUE_MARKERS: readonly Exclude<ShelfMarker, 'normal'>[] = ['disposal', 'reviewRequired', 'missing', 'misplaced']

/** 막대 높이(px). 0이 아닌 값은 보이도록 최소 높이를 둔다. max가 0이면 모두 0이다. */
export function barHeight(value: number | null, max: number, maxPx: number, minPx = 3): number {
  if (value === null || value <= 0 || max <= 0) return 0
  return Math.max(minPx, Math.round((value / max) * maxPx))
}

/** 차트 세로축의 최댓값: 모든 회차의 정상 권수와 이상 장서 합계 중 가장 큰 값 */
export function chartMax(counts: readonly StatusCounts[]): number {
  let max = 0
  for (const c of counts) {
    const issues = ISSUE_MARKERS.reduce((sum, key) => sum + (c[key] ?? 0), 0)
    max = Math.max(max, c.normal ?? 0, issues)
  }
  return max
}

/** 권수 표시. 알 수 없으면 대시 */
export function formatCount(value: number | null): string {
  return value === null ? '—' : String(value)
}
