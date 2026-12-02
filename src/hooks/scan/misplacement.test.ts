import { MutationObserver, QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ERROR_CODE } from '@/api/ApiError'
import { apiClient } from '@/api/client'
import { getMisplacementDecision, getMisplacementDecisions, saveMisplacementDecision } from '@/api/misplacements'
import { clearTokens } from '@/auth/tokenStore'
import { queryClient as appQueryClient } from '@/lib/queryClient'
import { createSeedData } from '@/mocks/scan/seed'
import { createScanStore, getScanStore, resetScanStore } from '@/mocks/scan/store'
import { relocateAll } from '@/test/relocate'
import { fail, fakeAdapter, ok, type FakeReply, type RecordedRequest } from '@/test/fakeAdapter'
import { memoryStorage } from '@/test/memoryStorage'
import { signIn } from '@/test/scanAuth'
import type { MisplacementDecision } from '@/types/scan/misplacement'
import type { ReviewResult } from '@/types/scan/review'
import { readAuthSession } from './authSession'
import { assertMisplacementSavable, MISPLACEMENT_DONE_CODE, MISPLACEMENT_UNVERIFIED_CODE } from './misplacementPrecheck'
import { PERMISSION_UNVERIFIED_CODE, SESSION_STATE_UNVERIFIED_CODE } from './mutationGuard'
import { scanKeys } from './queryKeys'
import { REVIEW_STALE_CODE } from './reviewPrecheck'
import { saveMisplacementMutationOptions } from './useMisplacements'

// 오배치 조치의 요청, 저장 직전의 확인, 저장 뒤의 캐시와 Mock 규칙

const SESSION = 2
const OBSERVATION = 11
const BASE = `/api/scan-sessions/${SESSION}/observations/${OBSERVATION}/misplacement-decision`
const originalAdapter = apiClient.defaults.adapter
let client: QueryClient
let requests: RecordedRequest[]
let reply: (request: RecordedRequest) => FakeReply | Error

const decision = (patch: Partial<MisplacementDecision> = {}) =>
  ({ decisionId: 1, sessionId: SESSION, observationId: OBSERVATION, bookId: 3, effective: true, ...patch }) as MisplacementDecision
const review = { reviewId: 7, action: 'IDENTIFY_BOOK', finalStatus: 'MISPLACED', finalBook: { bookId: 3 } } as ReviewResult

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('sessionStorage', memoryStorage())
  client = new QueryClient({ defaultOptions: appQueryClient.getDefaultOptions() })
  client.mount()
  reply = ({ method }) => (method === 'GET' ? ok(null) : ok(decision()))
  const adapter = fakeAdapter((request) => reply(request))
  requests = adapter.requests
  apiClient.defaults.adapter = adapter.adapter
})

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter
  client.unmount()
  client.clear()
  clearTokens()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('http 요청', () => {
  beforeEach(() => vi.stubEnv('VITE_API_MODE', 'http'))

  it('계약의 경로와 본문을 쓰고, 조치하지 않은 관측은 null이다', async () => {
    reply = ({ method, url }) => (method === 'PUT' ? ok(decision()) : ok(url.endsWith('decisions') ? [] : null))
    await getMisplacementDecisions(SESSION, 6)
    await expect(getMisplacementDecision(SESSION, OBSERVATION)).resolves.toBeNull()
    await saveMisplacementDecision(SESSION, OBSERVATION, { decision: 'RELOCATED', memo: '옮김' })
    expect(requests.map((r) => [r.method, r.url, r.query])).toEqual([
      ['GET', `/api/scan-sessions/${SESSION}/misplacement-decisions`, '?shelfId=6'],
      ['GET', BASE, ''],
      ['PUT', BASE, ''],
    ])
    expect(requests[2].data).toEqual({ decision: 'RELOCATED', memo: '옮김' })
  })

  it('실패를 Mock으로 대신하지 않는다', async () => {
    reply = () => fail(500, 'COMMON_999')
    await expect(getMisplacementDecisions(SESSION)).rejects.toMatchObject({ status: 500 })
  })

  function ready(status: 'REVIEW' | 'COMPLETED' = 'REVIEW') {
    signIn(client)
    client.setQueryData(scanKeys.session(SESSION), { id: SESSION, status })
    client.setQueryData(scanKeys.misplacements(SESSION), [decision({ observationId: 99 })])
    client.setQueryData(scanKeys.actionSummary(SESSION), { finalizable: false })
  }
  const submit = (precondition = () => assertMisplacementSavable(SESSION, 6, OBSERVATION, null)) =>
    new MutationObserver(client, saveMisplacementMutationOptions(client, SESSION, OBSERVATION))
      .mutate({ formSession: readAuthSession()?.key ?? null, body: { decision: 'RELOCATED', memo: null }, precondition })
      .then(
        () => 'ok' as const,
        (error: unknown) => error,
      )
  const puts = () => requests.filter((r) => r.method === 'PUT')

  it('지금 기록을 확인한 뒤 한 번 저장하고, 저장한 기록을 목록 캐시에 넣어 다시 받게 한다', async () => {
    ready()
    await expect(submit()).resolves.toBe('ok')
    expect(requests.map((r) => r.method)).toEqual(['GET', 'PUT'])
    const cached = client.getQueryState<MisplacementDecision[]>(scanKeys.misplacements(SESSION))!
    expect(cached.data!.map((d) => d.observationId)).toEqual([99, OBSERVATION])
    expect(cached.isInvalidated).toBe(true)
    // 조치 현황(확정 가능 여부)도 다시 받게 한다.
    expect(client.getQueryState(scanKeys.actionSummary(SESSION))!.isInvalidated).toBe(true)
  })

  it.each<[string, () => void, string]>([
    ['사서가 아니면', () => signIn(client, { role: 'STUDENT_WORKER' as never }), PERMISSION_UNVERIFIED_CODE],
    ['확정한 회차면', () => client.setQueryData(scanKeys.session(SESSION), { status: 'COMPLETED' }), SESSION_STATE_UNVERIFIED_CODE],
  ])('%s 보내지 않는다', async (_label, arrange, code) => {
    ready()
    arrange()
    await expect(submit()).resolves.toMatchObject({ code })
    expect(requests).toEqual([])
  })

  it.each<[string, () => FakeReply | Error, string]>([
    ['다른 사서가 이미 저장했으면', () => ok(decision()), MISPLACEMENT_DONE_CODE],
    ['지금 기록을 확인하지 못하면', () => new Error('offline'), MISPLACEMENT_UNVERIFIED_CODE],
  ])('%s 덮어쓰지 않는다', async (_label, current, code) => {
    ready()
    reply = current
    await expect(submit()).resolves.toMatchObject({ code })
    expect(puts()).toEqual([])
  })

  it('무효 기록만 있으면 다시 저장한다', async () => {
    ready()
    reply = ({ method }) => ok(method === 'GET' ? decision({ effective: false }) : decision())
    await expect(submit()).resolves.toBe('ok')
    expect(puts()).toHaveLength(1)
  })

  it('화면의 검토 기록과 지금의 검토가 다르면 보내지 않는다', async () => {
    ready()
    reply = () =>
      ok({ items: { content: [{ observationId: OBSERVATION, review: { ...review, comment: '바뀜' } }], totalPages: 1 } })
    await expect(submit(() => assertMisplacementSavable(SESSION, 6, OBSERVATION, review))).resolves.toMatchObject({
      code: REVIEW_STALE_CODE,
    })
    expect(puts()).toEqual([])
  })

  it('결과를 알 수 없으면 다시 보내지 않고 조치 기록을 다시 받게 한다', async () => {
    ready()
    reply = ({ method }) => (method === 'GET' ? ok(null) : fail(500, 'COMMON_999'))
    await expect(submit()).resolves.toMatchObject({ status: 500 })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(puts()).toHaveLength(1)
    expect(client.getQueryState(scanKeys.misplacements(SESSION))!.isInvalidated).toBe(true)
  })
})

describe('Mock 저장 규칙', () => {
  beforeEach(() => resetScanStore({ now: () => Date.parse('2026-11-26T03:00:00Z') }))
  const store = () => getScanStore()
  const observationOf = (sessionId: number, status: string) =>
    store().snapshot().observations.find((o) => o.sessionId === sessionId && o.analysisStatus === status)!
  const save = (sessionId: number, observationId: number) =>
    store().saveMisplacementDecision(sessionId, observationId, { decision: 'RELOCATED' })

  it('REVIEW 회차의 오배치만 저장하고 도서는 바꾸지 않는다', () => {
    const target = observationOf(2, 'MISPLACED')
    const books = JSON.stringify(store().snapshot().books)
    expect(save(2, target.id)).toMatchObject({ effective: true, invalidReason: null, bookId: target.bookId })
    expect(JSON.stringify(store().snapshot().books)).toBe(books)
    expect(() => save(2, observationOf(2, 'NORMAL').id)).toThrowError(
      expect.objectContaining({ code: ERROR_CODE.MISPLACEMENT_NOT_TARGET }),
    )
    const finished = store().snapshot().observations.find(
      (o) => o.analysisStatus === 'MISPLACED' && store().getSession(o.sessionId).status === 'COMPLETED',
    )!
    expect(() => save(finished.sessionId, finished.id)).toThrowError(
      expect.objectContaining({ code: ERROR_CODE.MISPLACEMENT_SESSION_NOT_OPEN }),
    )
  })

  it('같은 내용의 재저장은 기록을 바꾸지 않고, 회차를 삭제하면 기록도 없어진다', () => {
    const target = observationOf(2, 'MISPLACED')
    const first = save(2, target.id)
    expect(save(2, target.id)).toEqual(first)
    expect(store().getMisplacementDecisions(2)).toHaveLength(1)
    store().deleteSession(2)
    expect(store().snapshot().misplacementDecisions).toEqual([])
  })
})

describe('Mock 회차 확정 (Backend와 같은 조건)', () => {
  beforeEach(() => resetScanStore({ now: () => Date.parse('2026-11-26T03:00:00Z') }))
  const store = () => getScanStore()
  const SESSION_ID = 2

  /** 회차 2의 남은 검토를 마친다. */
  function finishReviews() {
    for (const item of store().getReviews(SESSION_ID, { reviewed: false, size: 100 }).items.content) {
      store().saveReview(SESSION_ID, item.observationId, { action: 'EXCLUDE' })
    }
  }

  it('검토와 오배치 이동을 모두 마쳐야 확정하고, 현황의 finalizable과 거절 코드가 일치한다', () => {
    expect(store().getActionSummary(SESSION_ID).finalizable).toBe(false)
    expect(() => store().finalizeSession(SESSION_ID)).toThrowError(
      expect.objectContaining({ code: ERROR_CODE.SCAN_REVIEW_INCOMPLETE }),
    )
    finishReviews()
    const pending = store().getActionSummary(SESSION_ID)
    expect(pending.misplaced.remaining).toBeGreaterThan(0)
    expect(() => store().finalizeSession(SESSION_ID)).toThrowError(
      expect.objectContaining({ code: ERROR_CODE.SCAN_MISPLACEMENT_INCOMPLETE }),
    )

    relocateAll(store(), SESSION_ID)
    const ready = store().getActionSummary(SESSION_ID)
    expect(ready).toMatchObject({ finalizable: true, misplaced: { remaining: 0, relocated: pending.misplaced.total } })
    const moved = store().getMisplacementDecisions(SESSION_ID)
    const response = store().finalizeSession(SESSION_ID)

    expect(response.summary.relocated).toBe(pending.misplaced.total)
    // 이동한 도서는 정상 배치 서가에 있고 소재불명 후보가 아니다.
    const candidates = new Set(
      store().getMissingCandidates(SESSION_ID, { size: 100 }).content.map((c) => c.book.bookId),
    )
    for (const { bookId, expectedShelf } of moved) {
      expect(store().getBook(bookId).currentShelf?.id).toBe(expectedShelf!.shelfId)
      expect(candidates.has(bookId)).toBe(false)
    }
    expect(store().getActionSummary(SESSION_ID).finalizable).toBe(false)
  })

  it('앱의 시드는 확정한 회차에 미조치 오배치를 남기지 않는다', () => {
    const data = createSeedData({ identifyAll: true, relocateCompleted: true })
    const app = createScanStore(data)
    for (const session of data.sessions.filter((s) => s.status === 'COMPLETED')) {
      expect([session.id, app.getActionSummary(session.id).misplaced.remaining]).toEqual([session.id, 0])
    }
  })
})
