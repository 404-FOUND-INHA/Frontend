import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it } from 'vitest'
import { resetDisposalDecisionStore } from '@/mocks/disposal/decisionStore'
import { SEED_ZONES } from '@/mocks/scan/seed'
import { resetScanStore } from '@/mocks/scan/store'
import { disposalDecisionsQueryOptions, disposalKeys } from './useDisposalDecisions'

beforeEach(() => {
  resetScanStore()
  resetDisposalDecisionStore()
})

describe('폐기 조치 Query', () => {
  it('생략한 조건과 공백 자료실은 같은 키다', () => {
    expect(disposalKeys.decisions({ zone: '  ' })).toEqual(disposalKeys.decisions())
    expect(disposalKeys.decisions({ zone: ' A ' })).toEqual(['disposal', 'decisions', { decision: undefined, zone: 'A', page: 0, size: 20 }])
    expect(disposalKeys.decisions().slice(0, 2)).toEqual(disposalKeys.allDecisions())
  })

  it('키의 조건으로 조회한다', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const page = await client.fetchQuery(
      disposalDecisionsQueryOptions({ decision: 'DISPOSE', zone: SEED_ZONES.HUMANITIES, size: 5 }),
    )
    expect(page.content).toHaveLength(5)
    expect(page.totalElements).toBe(6)
  })
})
