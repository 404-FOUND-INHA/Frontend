import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getDisposalCandidates, getMissingCandidates } from '@/api/scanResults'
import { invalidateAfterCreate } from '@/hooks/scan/invalidate'
import { scanKeys } from '@/hooks/scan/queryKeys'
import { SEED_SESSION_IDS } from '@/mocks/scan/seed'
import { resetScanStore } from '@/mocks/scan/store'
import { disposalCountQueryOptions, homeKeys, missingCountQueryOptions, openSessionsQueryOptions } from './homeQueries'

const { COMPLETED_LATEST, VISION_WAITING } = SEED_SESSION_IDS
let client: QueryClient

beforeEach(() => {
  resetScanStore({ now: () => Date.parse('2026-11-26T03:00:00Z') })
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

afterEach(() => client.clear())

const startsWith = (key: readonly unknown[], prefix: readonly unknown[]) =>
  prefix.every((part, i) => JSON.stringify(key[i]) === JSON.stringify(part))

describe('홈 쿼리 키', () => {
  it('기존 장서점검 무효화 접두사 아래에 있다', () => {
    expect(startsWith(homeKeys.openSessions(), scanKeys.sessionLists())).toBe(true)
    expect(startsWith(homeKeys.missingCount(5), scanKeys.sessionMissingCandidates(5))).toBe(true)
    expect(startsWith(homeKeys.disposalSummary(5), scanKeys.allDisposalCandidates())).toBe(true)
  })

  it('같은 접두사의 다른 조회(무한 목록, 전체 목록)와 키가 겹치지 않는다', () => {
    const keys = [
      homeKeys.missingCount(5),
      scanKeys.missingCandidates(5),
      scanKeys.allMissingCandidates(5),
      homeKeys.disposalSummary(5),
      scanKeys.disposalCandidates(5),
      scanKeys.disposalCandidatesByShelf(5),
      homeKeys.openSessions(),
      scanKeys.completedSessions(),
    ].map((key) => JSON.stringify(key))
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('홈 조회', () => {
  it('진행 중 회차는 IN_PROGRESS·REVIEW 회차만 모두 가져온다', async () => {
    const sessions = await client.fetchQuery(openSessionsQueryOptions())
    expect(sessions.length).toBeGreaterThan(0)
    expect(sessions.every((s) => s.status === 'IN_PROGRESS' || s.status === 'REVIEW')).toBe(true)
    expect(sessions.map((s) => s.id)).toContain(VISION_WAITING)
  })

  it('후보 수는 목록 API의 전체 건수와 같다', async () => {
    const missing = await client.fetchQuery(missingCountQueryOptions(COMPLETED_LATEST))
    const disposal = await client.fetchQuery(disposalCountQueryOptions(COMPLETED_LATEST))
    expect(missing).toBe((await getMissingCandidates(COMPLETED_LATEST)).totalElements)
    expect(disposal).toBe((await getDisposalCandidates(COMPLETED_LATEST)).summary.disposalReview)
    expect(disposal).toBeGreaterThan(0)
  })

  it('조회할 수 없는 ID(NaN)이면 요청하지 않는다', () => {
    expect(missingCountQueryOptions(Number.NaN).enabled).toBe(false)
    expect(disposalCountQueryOptions(Number.NaN).enabled).toBe(false)
  })

  it('회차를 만들면 진행 중 회차 캐시가 무효화된다', async () => {
    await client.fetchQuery(openSessionsQueryOptions())
    await invalidateAfterCreate(client)
    expect(client.getQueryState(homeKeys.openSessions())?.isInvalidated).toBe(true)
  })
})
