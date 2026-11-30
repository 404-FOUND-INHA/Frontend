import { describe, expect, it } from 'vitest'
import { ApiError } from '@/api/ApiError'
import { findInvariantViolations } from './invariants'
import { SEED_SESSION_IDS, createSeedData } from './seed'
import { createScanStore } from './store'

// Mock 저장소의 회차 삭제. Backend ScanSessionDeleteService의 상태·거절 규칙을 따른다.

const NOW = Date.parse('2026-11-24T03:00:00Z')
const newStore = (data = createSeedData()) => createScanStore(data, { now: () => NOW })
const rejection = (run: () => unknown) => {
  try {
    run()
  } catch (error) {
    const { status, code } = error as ApiError
    return { status, code }
  }
  return null
}

const { VISION_WAITING, REVIEW_PARTIAL, COMPLETED_LATEST } = SEED_SESSION_IDS

describe('회차 삭제', () => {
  it.each([
    ['IN_PROGRESS', VISION_WAITING],
    ['REVIEW', REVIEW_PARTIAL],
  ])('%s: 회차와 점검 기록만 지우고 같은 자료실에 새 회차를 만들 수 있다', (_status, id) => {
    const store = newStore()
    const before = store.snapshot()
    const zone = store.getSession(id).zone!
    const observationIds = new Set(before.observations.filter((o) => o.sessionId === id).map((o) => o.id))

    store.deleteSession(id)
    const after = store.snapshot()

    expect(rejection(() => store.getSession(id))).toEqual({ status: 404, code: 'SCAN_001' })
    expect(store.getSessions({ size: 100 }).content.map((s) => s.id)).not.toContain(id)
    expect(after.sessions).toStrictEqual(before.sessions.filter((s) => s.id !== id))
    expect(after.sessionShelves).toStrictEqual(before.sessionShelves.filter((s) => s.sessionId !== id))
    expect(after.observations).toStrictEqual(before.observations.filter((o) => o.sessionId !== id))
    expect(after.reviews).toStrictEqual(before.reviews.filter((r) => !observationIds.has(r.observationId)))
    for (const kept of ['books', 'shelves', 'users', 'missingCandidates', 'evaluations'] as const) {
      expect(after[kept]).toStrictEqual(before[kept])
    }
    expect(findInvariantViolations(after)).toEqual([])
    expect(store.getRooms().find((room) => room.zone === zone)?.hasOpenSession).toBe(false)
    expect(store.createSession({ sessionName: '새 회차', zone }).id).toBeGreaterThan(id)
  })

  it('검토 결과가 있던 REVIEW 회차에는 실제로 관측과 검토가 있었다', () => {
    const data = createSeedData()
    const ids = new Set(data.observations.filter((o) => o.sessionId === REVIEW_PARTIAL).map((o) => o.id))
    expect(ids.size).toBeGreaterThan(0)
    expect(data.reviews.some((r) => ids.has(r.observationId))).toBe(true)
  })

  it.each([
    ['확정한 회차', COMPLETED_LATEST, { status: 409, code: 'SCAN_011' }],
    ['없는 회차', 999, { status: 404, code: 'SCAN_001' }],
    ['정수가 아닌 ID', 1.5, { status: 400, code: 'COMMON_001' }],
  ])('%s는 거절하고 아무것도 바꾸지 않는다', (_label, id, expected) => {
    const store = newStore()
    const before = store.snapshot()

    expect(rejection(() => store.deleteSession(id))).toEqual(expected)
    expect(store.snapshot()).toStrictEqual(before)
  })

  it.each(['missingCandidates', 'evaluations'] as const)('확정 전 회차에 %s가 있으면 SCAN_012', (kind) => {
    const data = createSeedData()
    const source = data[kind][0]
    ;(data[kind] as { id: number; sessionId: number }[]).push({ ...source, id: 9_999, sessionId: REVIEW_PARTIAL })
    const store = newStore(data)
    const before = store.snapshot()

    expect(rejection(() => store.deleteSession(REVIEW_PARTIAL))).toEqual({ status: 409, code: 'SCAN_012' })
    expect(store.snapshot()).toStrictEqual(before)
  })
})
