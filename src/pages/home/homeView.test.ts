import { describe, expect, it } from 'vitest'
import type { ScanAnalysisResponse } from '@/types/scan/analysis'
import type { ScanRoomResponse, ScanSessionResponse } from '@/types/scan/api'
import {
  barHeight,
  chartMax,
  formatCount,
  heroAction,
  pickHeroSession,
  pickRoom,
  recentFinalizedSessions,
  sessionShortLabel,
  statusCounts,
} from './homeView'

function session(id: number, over: Partial<ScanSessionResponse> = {}): ScanSessionResponse {
  return {
    id,
    sessionName: `회차 ${id}`,
    status: 'COMPLETED',
    processingStage: 'ANALYSIS_DONE',
    zone: 'A실',
    floorNo: 3,
    plannedStartDate: null,
    startedAt: null,
    finalizedAt: '2026-01-01T00:00:00',
    createdAt: '2026-01-01T00:00:00',
    ...over,
  }
}

const room = (zone: string): ScanRoomResponse => ({ zone, floorNo: 1, shelfCount: 3, hasOpenSession: false })
const ROOMS = [room('A실'), room('B실'), room('C실')]

function analysis(normal: number, misplaced: number, reviewRequired: number): ScanAnalysisResponse {
  return {
    session: { id: 1, status: 'REVIEW', processingStage: 'ANALYSIS_DONE' },
    counts: { total: normal + misplaced + reviewRequired, normal, misplaced, reviewRequired },
    reasonCounts: {},
    shelves: [],
  }
}

describe('기준 자료실', () => {
  it('최근 확정 회차의 자료실을 우선한다', () => {
    expect(pickRoom(ROOMS, session(1, { zone: 'B실' }), [session(2, { zone: 'C실', status: 'REVIEW' })])?.zone).toBe('B실')
  })

  it('확정 이력이 없으면 진행 중 회차의 자료실, 그것도 없으면 첫 자료실이다', () => {
    expect(pickRoom(ROOMS, null, [session(2, { zone: '없는실' }), session(3, { zone: 'C실' })])?.zone).toBe('C실')
    expect(pickRoom(ROOMS, null, [])?.zone).toBe('A실')
    expect(pickRoom([], null, [])).toBeNull()
  })

  it('확정 회차의 자료실이 목록에 없으면 다음 규칙으로 넘어간다', () => {
    expect(pickRoom(ROOMS, session(1, { zone: '없는실' }), [])?.zone).toBe('A실')
  })
})

describe('기준 회차', () => {
  it('자료실의 진행 중 회차가 있으면 그 회차, 없으면 최근 확정 회차다', () => {
    const open = [session(2, { zone: 'B실', status: 'REVIEW' }), session(3, { zone: 'A실', status: 'IN_PROGRESS' })]
    const latest = session(1)
    expect(pickHeroSession('A실', open, latest)?.id).toBe(3)
    expect(pickHeroSession('C실', open, latest)?.id).toBe(1)
    expect(pickHeroSession('C실', open, null)).toBeNull()
  })
})

describe('최근 확정 회차', () => {
  it('자료실의 확정 회차 중 최근 3개를 오래된 순으로 돌려준다', () => {
    const sessions = [
      session(1, { finalizedAt: '2025-06-18T17:30:00' }),
      session(2, { finalizedAt: '2026-06-20T17:30:00' }),
      session(3, { finalizedAt: '2024-12-01T10:00:00' }),
      session(4, { finalizedAt: '2025-12-15T17:30:00' }),
      session(5, { finalizedAt: '2027-01-01T00:00:00', zone: 'B실' }),
      session(6, { status: 'REVIEW', finalizedAt: null }),
    ]
    expect(recentFinalizedSessions(sessions, 'A실').map((s) => s.id)).toEqual([1, 4, 2])
  })

  it('확정 시각 표기가 달라도(소수 초) 시간 순으로 비교하고, 같으면 ID 순이다', () => {
    const sessions = [
      session(2, { finalizedAt: '2026-01-01T00:00:00.5' }),
      session(1, { finalizedAt: '2026-01-01T00:00:00.500000' }),
      session(3, { finalizedAt: '2026-01-01T00:00:00' }),
    ]
    expect(recentFinalizedSessions(sessions, 'A실').map((s) => s.id)).toEqual([3, 1, 2])
  })
})

describe('차트 축 이름', () => {
  it('회차명의 연도·학기를 줄이고, 형식이 다르면 확정일이나 회차명이다', () => {
    expect(sessionShortLabel({ sessionName: '2026년 1학기 정기 장서점검', finalizedAt: null })).toBe('26년 1학기')
    expect(sessionShortLabel({ sessionName: '수시 점검', finalizedAt: '2026-03-02T10:00:00' })).toBe('2026.03.02')
    expect(sessionShortLabel({ sessionName: '수시 점검', finalizedAt: null })).toBe('수시 점검')
  })
})

describe('상태별 권수', () => {
  it('확정 회차는 분석 결과와 후보 수를 모두 쓴다', () => {
    const counts = statusCounts({ session: session(1), analysis: analysis(100, 5, 2), missing: 3, disposal: 7 })
    expect(counts).toEqual({ normal: 100, misplaced: 5, missing: 3, reviewRequired: 2, disposal: 7 })
  })

  it('검토 중 회차는 소재불명·폐기 검토를 아직 모른다(0이 아니다)', () => {
    const counts = statusCounts({
      session: session(1, { status: 'REVIEW' }),
      analysis: analysis(120, 5, 3),
      missing: 9,
      disposal: 9,
    })
    expect(counts).toEqual({ normal: 120, misplaced: 5, missing: null, reviewRequired: 3, disposal: null })
  })

  it('촬영 결과 수신 전이거나 응답을 받지 못했으면 모두 모른다', () => {
    const waiting = session(1, { status: 'IN_PROGRESS', processingStage: 'VISION_WAITING' })
    expect(Object.values(statusCounts({ session: waiting, analysis: analysis(0, 0, 0), missing: 0, disposal: 0 }))).toEqual(
      [null, null, null, null, null],
    )
    expect(statusCounts({ session: session(1), analysis: undefined, missing: undefined, disposal: 0 })).toEqual({
      normal: null,
      misplaced: null,
      missing: null,
      reviewRequired: null,
      disposal: 0,
    })
  })

  it('모르는 값은 대시로 표시한다', () => {
    expect(formatCount(null)).toBe('—')
    expect(formatCount(0)).toBe('0')
  })
})

describe('바로가기', () => {
  it('회차 상태에 맞는 문구와 경로다', () => {
    expect(heroAction(null)).toEqual({ label: '새 점검 시작하기', to: '/scan/new' })
    expect(heroAction(session(7, { status: 'IN_PROGRESS' }))).toEqual({ label: '점검 진행 상황 보기', to: '/scan/7' })
    expect(heroAction(session(7, { status: 'REVIEW' }), 3)).toEqual({ label: '검토 이어하기 · 미처리 3건', to: '/scan/7' })
    expect(heroAction(session(7, { status: 'REVIEW' }), 0).label).toBe('검토 완료 · 회차 확정하기')
    expect(heroAction(session(7, { status: 'REVIEW' })).label).toBe('검토 이어하기')
    expect(heroAction(session(7))).toEqual({ label: '점검 결과 보기', to: '/scan/7' })
  })
})

describe('차트 크기', () => {
  it('최댓값은 정상 권수와 이상 장서 합계 중 큰 값이다', () => {
    expect(
      chartMax([
        { normal: 90, misplaced: 1, missing: 1, reviewRequired: 1, disposal: 1 },
        { normal: 20, misplaced: 40, missing: 30, reviewRequired: null, disposal: 30 },
      ]),
    ).toBe(100)
    expect(chartMax([])).toBe(0)
  })

  it('막대 높이는 비례하고, 0보다 큰 값은 최소 높이를 보장한다', () => {
    expect(barHeight(50, 100, 140)).toBe(70)
    expect(barHeight(1, 1000, 140)).toBe(3)
    expect(barHeight(0, 100, 140)).toBe(0)
    expect(barHeight(null, 100, 140)).toBe(0)
    expect(barHeight(5, 0, 140)).toBe(0)
  })
})
