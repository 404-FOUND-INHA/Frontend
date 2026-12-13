import { MutationObserver, QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { clearTokens } from '@/auth/tokenStore'
import { DISPOSAL_STALE_CODE, saveDisposalDecisionMutationOptions } from '@/hooks/disposal/useDisposalReview'
import { queryClient as appQueryClient } from '@/lib/queryClient'
import { createSeedData } from '@/mocks/scan/seed'
import { createScanStore } from '@/mocks/scan/store'
import { buildShelfMapModel, toSource, type ShelfMapSources } from '@/pages/shelf/shelfMapModel'
import { buildStatusList } from '@/pages/shelf/statusList/statusListModel'
import { fakeAdapter, ok, type FakeReply, type RecordedRequest } from '@/test/fakeAdapter'
import { memoryStorage } from '@/test/memoryStorage'
import { signIn } from '@/test/scanAuth'
import type { DisposalDecisionResponse } from '@/types/disposal/decision'
import type { MissingCandidateResponse } from '@/types/scan/missingCandidate'
import { readAuthSession } from './authSession'
import { assertMissingUnchanged, MISSING_STALE_CODE } from './missingPrecheck'

// 2차 조치(소재불명 확인, 폐기 결정)의 저장 직전 확인과, 결정에 따른 서가의 집계

const originalAdapter = apiClient.defaults.adapter
let client: QueryClient
let requests: RecordedRequest[]
let reply: (request: RecordedRequest) => FakeReply | Error

const pageOf = <T,>(content: T[]) => ok({ content, page: 0, size: 100, totalElements: content.length, totalPages: 1 })
const decision = (patch: Partial<DisposalDecisionResponse> = {}) =>
  ({ decisionId: 1, evaluationId: 7, decision: 'KEEP', memo: null, decidedAt: '2026-12-02T10:00:00', ...patch }) as DisposalDecisionResponse

beforeEach(() => {
  vi.stubEnv('VITE_API_MODE', 'http')
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('sessionStorage', memoryStorage())
  client = new QueryClient({ defaultOptions: appQueryClient.getDefaultOptions() })
  const adapter = fakeAdapter((request) => reply(request))
  requests = adapter.requests
  apiClient.defaults.adapter = adapter.adapter
})

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter
  client.clear()
  clearTokens()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('폐기 결정 저장', () => {
  const submit = (base: DisposalDecisionResponse | null) =>
    new MutationObserver(client, saveDisposalDecisionMutationOptions(client))
      .mutate({
        evaluationId: 7,
        request: { decision: 'DISPOSE', memo: null },
        formSession: readAuthSession()?.key ?? null,
        base,
        zone: '가',
      })
      .then(
        () => 'ok' as const,
        (error: unknown) => error,
      )
  const puts = () => requests.filter((r) => r.method === 'PUT')

  it('화면의 조치가 지금과 같으면 한 번 저장한다', async () => {
    signIn(client)
    reply = ({ method }) => (method === 'GET' ? ok({ decision: decision() }) : ok(decision({ decision: 'DISPOSE' })))
    await expect(submit(decision())).resolves.toBe('ok')
    expect(requests.map((r) => [r.method, r.url])).toEqual([
      ['GET', '/api/evaluations/7/disposal-decision'],
      ['PUT', '/api/evaluations/7/disposal-decision'],
    ])
    expect(puts()).toHaveLength(1)
    expect(puts()[0].data).toEqual({ decision: 'DISPOSE', memo: null })
  })

  it('그사이 다른 조치가 저장됐으면 덮어쓰지 않는다', async () => {
    signIn(client)
    reply = () => ok({ decision: decision({ memo: '다른 사서' }) })
    await expect(submit(null)).resolves.toMatchObject({ code: DISPOSAL_STALE_CODE })
    expect(puts()).toEqual([])
  })

  it('사서로 확인되지 않으면 아무 요청도 보내지 않는다', async () => {
    signIn(client, { role: 'STUDENT_WORKER' as never })
    reply = () => pageOf([])
    await expect(submit(null)).resolves.toMatchObject({ status: 0 })
    expect(requests).toEqual([])
  })
})

describe('소재불명 저장 전 확인', () => {
  const candidate = { candidateId: 3, status: 'PENDING', note: null, reviewedAt: null } as MissingCandidateResponse

  it('기록이 같으면 통과하고, 그사이 바뀌었으면 보내지 않게 막는다', async () => {
    reply = () => pageOf([candidate])
    await expect(assertMissingUnchanged(2, candidate)).resolves.toBeUndefined()
    reply = () => pageOf([{ ...candidate, status: 'NOT_FOUND', reviewedAt: '2026-12-02T10:00:00' }])
    await expect(assertMissingUnchanged(2, candidate)).rejects.toMatchObject({ code: MISSING_STALE_CODE })
  })
})

describe('폐기 결정에 따른 서가의 집계', () => {
  const store = createScanStore(createSeedData())
  const SESSION = 5
  const session = store.getSession(SESSION)
  const ready = <T,>(data: T) => toSource({ data, isError: false, error: null })
  const analysis = store.getAnalysis(SESSION)
  const disposal = store.getDisposalCandidatesByShelf(SESSION)
  const sources: ShelfMapSources = {
    shelves: { status: 'ready', stale: false, data: store.getShelves({ zone: session.zone!, includeInactive: true }) },
    analysis: ready(analysis),
    reviews: ready(store.getReviews(SESSION, { size: 100 }).items.content),
    finalized: true,
    missing: ready(store.getMissingCandidates(SESSION, { size: 100 }).content),
    disposal: ready(disposal),
    evaluation: ready(store.getDisposalCandidates(SESSION).summary),
    observations: new Map(
      analysis.shelves.map((s) => [s.shelfId, ready(store.getShelfObservations(SESSION, s.shelfId))]),
    ),
  }
  const group = disposal.shelves.find((g) => g.books.length >= 3)!
  const [kept, selected, held] = group.books.map((b) => b.bookId)
  const entryWith = (disposalDecisions: ShelfMapSources['disposalDecisions']) => {
    const model = buildShelfMapModel({ ...sources, disposalDecisions })
    if (model.kind !== 'map') throw new Error('배치도 모델이 필요합니다')
    return { model, entry: model.entries.find((e) => e.shelfId === group.shelf!.shelfId)! }
  }

  it('유지는 폐기 검토에서 빠져 정상이 되고, 폐기 대상은 따로 세며, 조치 보류는 조치 전이다', () => {
    const before = entryWith(ready([])).entry
    const { model, entry } = entryWith(
      ready([
        decision({ bookId: kept, decision: 'KEEP' }),
        decision({ bookId: selected, decision: 'DISPOSE' }),
        decision({ bookId: held, decision: 'HOLD' }),
      ]),
    )
    expect([entry.disposal, entry.disposalSelected]).toEqual([before.disposal! - 2, 1])
    // 유지한 도서가 이 서가에서 정상으로 관측됐으면 정상 권수에 더해진다.
    expect(entry.normal as number).toBeGreaterThanOrEqual(before.normal as number)
    const list = buildStatusList(model, { ...sources, disposalDecisions: ready([decision({ bookId: kept })]) }, 'disposal')
    expect(list.state === 'list' && list.items.some((item) => item.key === `disposal:${kept}`)).toBe(false)
  })

  it('조치를 조회하지 못하면 폐기 검토 권수와 정상 권수를 말하지 않는다', () => {
    const { model, entry } = entryWith({ status: 'error' })
    expect(entry.disposal).toBeNull()
    expect(entry.normal).toBe('error')
    expect(entry.markers).not.toContain('normal')
    expect(buildStatusList(model, { ...sources, disposalDecisions: { status: 'error' } }, 'disposal')).toMatchObject({
      total: null,
      failed: true,
    })
  })
})
