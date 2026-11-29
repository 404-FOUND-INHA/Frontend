import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getDisposalCandidates, getMissingCandidates } from '@/api/scanResults'
import { scanKeys } from '@/hooks/scan/queryKeys'
import { SEED_SESSION_IDS } from '@/mocks/scan/seed'
import { resetScanStore } from '@/mocks/scan/store'
import { disposalCountQueryOptions, homeKeys, homeSessionsQueryOptions, missingCountQueryOptions } from './homeQueries'

const { COMPLETED_LATEST, VISION_WAITING } = SEED_SESSION_IDS
let client: QueryClient

beforeEach(() => {
  resetScanStore({ now: () => Date.parse('2026-11-26T03:00:00Z') })
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

afterEach(() => client.clear())

describe('홈 쿼리 키', () => {
  it('홈 키는 모두 home 아래에 있어 Mock을 쓰는 장서점검 화면의 캐시와 섞이지 않는다', () => {
    const keys = [
      homeKeys.rooms(),
      homeKeys.sessions(['COMPLETED']),
      homeKeys.analysis(5),
      homeKeys.reviewSummary(5),
      homeKeys.missingCount(5),
      homeKeys.disposalCount(5),
    ]
    for (const key of keys) expect(key[0]).toBe('home')
    expect(scanKeys.rooms()[0]).toBe('scan')
  })
})

describe('홈 조회 (mock 모드)', () => {
  it('진행 중 회차는 IN_PROGRESS·REVIEW 회차만 모두 가져온다', async () => {
    const sessions = await client.fetchQuery(homeSessionsQueryOptions(['IN_PROGRESS', 'REVIEW']))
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

  it('홈 조회는 다른 화면에서 바뀐 내용을 반영하도록 매번 새로 불러온다', () => {
    expect(homeSessionsQueryOptions(['COMPLETED']).staleTime).toBe(0)
    expect(missingCountQueryOptions(1).staleTime).toBe(0)
  })
})
