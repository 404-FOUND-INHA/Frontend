import { MutationObserver, QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { clearTokens } from '@/auth/tokenStore'
import { queryClient as appQueryClient } from '@/lib/queryClient'
import { fakeAdapter, ok, type FakeReply, type RecordedRequest } from '@/test/fakeAdapter'
import { memoryStorage } from '@/test/memoryStorage'
import { signIn } from '@/test/scanAuth'
import type { EvaluationStatusResponse } from '@/types/scan/evaluationRun'
import { readAuthSession } from './authSession'
import { scanKeys } from './queryKeys'
import { retryEvaluationMutationOptions } from './useRetryEvaluation'
import {
  EVALUATION_POLL_ERROR_MS,
  EVALUATION_POLL_MS,
  evaluationStatusQueryOptions,
} from './useEvaluationStatus'
import { invalidateAfterEvaluationEnd } from './invalidate'
import { disposalKeys } from '@/hooks/disposal/useDisposalDecisions'

// 가치평가 상태 조회의 주기, 재시도 요청, 완료 뒤 갱신 (http 모드, 가짜 응답)

const originalAdapter = apiClient.defaults.adapter
const SESSION = 4
let client: QueryClient
let requests: RecordedRequest[]
let reply: (request: RecordedRequest) => FakeReply | Error

const run = (patch: Partial<EvaluationStatusResponse> = {}): EvaluationStatusResponse => ({
  sessionId: SESSION, sessionStatus: 'COMPLETED', status: 'FAILED', stage: 'JEV', totalBooks: 5, processedBooks: 2,
  jevSucceeded: 2, jevFailed: 0, evaluatedBooks: 0, notEvaluable: 0, disposalCandidates: 0, startedAt: null,
  completedAt: null, retryable: true, errorMessage: 'x', failures: [], ...patch,
})
const envelope = (data: unknown) => ({ status: 200, data: { success: true, data } })
const failure = (status: number, code: string) => ({ status, data: { success: false, code, message: 'x', errors: [] } })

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

describe('상태 조회 주기', () => {
  const interval = (data: EvaluationStatusResponse | undefined, status: 'success' | 'error' = 'success') => {
    const options = evaluationStatusQueryOptions(SESSION)
    const refetchInterval = options.refetchInterval as (q: unknown) => number | false
    return refetchInterval({ state: { data, status } })
  }

  it('진행 중일 때만 1초마다 조회한다', () => {
    expect(interval(run({ status: 'PENDING' }))).toBe(EVALUATION_POLL_MS)
    expect(interval(run({ status: 'RUNNING' }))).toBe(EVALUATION_POLL_MS)
    for (const status of ['COMPLETED', 'PARTIALLY_FAILED', 'FAILED', 'NOT_STARTED'] as const) {
      expect(interval(run({ status }))).toBe(false)
    }
    expect(interval(undefined)).toBe(false)
  })

  it('조회가 실패하는 동안에도 진행 중이던 상태는 느리게 이어서 확인한다', () => {
    expect(interval(run({ status: 'RUNNING' }), 'error')).toBe(EVALUATION_POLL_ERROR_MS)
    expect(interval(run({ status: 'COMPLETED' }), 'error')).toBe(false)
  })

  it('다른 회차의 상태는 이 회차의 것으로 받지 않는다', async () => {
    signIn(client)
    reply = () => envelope(run({ sessionId: 99 }))
    await expect(client.fetchQuery({ ...evaluationStatusQueryOptions(SESSION), staleTime: 0 })).rejects.toThrow('다른 회차')
    expect(client.getQueryData(scanKeys.evaluationStatus(SESSION))).toBeUndefined()
  })

  it('조회 실패는 마지막으로 받은 상태를 지우지 않는다', async () => {
    signIn(client)
    const options = { ...evaluationStatusQueryOptions(SESSION), staleTime: 0, retry: false }
    reply = () => envelope(run({ status: 'RUNNING', processedBooks: 3 }))
    await client.fetchQuery(options)
    reply = () => new Error('network')
    await expect(client.fetchQuery(options)).rejects.toBeDefined()
    expect(client.getQueryData<EvaluationStatusResponse>(scanKeys.evaluationStatus(SESSION))?.processedBooks).toBe(3)
    expect(client.getQueryState(scanKeys.evaluationStatus(SESSION))?.status).toBe('error')
  })
})

describe('가치평가 재시도', () => {
  const submit = () =>
    new MutationObserver(client, retryEvaluationMutationOptions(client, SESSION))
      .mutate({ formSession: readAuthSession()?.key ?? null })
      .then(
        () => 'ok' as const,
        (error: unknown) => error,
      )
  const posts = () => requests.filter((r) => r.method === 'POST')

  it('성공하면 응답 상태를 캐시에 넣고 body 없이 한 번만 보낸다', async () => {
    signIn(client)
    reply = () => ({ status: 202, data: { success: true, data: run({ status: 'PENDING', retryable: false, totalBooks: 0 }) } })
    await expect(submit()).resolves.toBe('ok')
    expect(posts()).toHaveLength(1)
    expect(posts()[0].url).toBe(`/api/scan-sessions/${SESSION}/evaluations/retry`)
    expect(posts()[0].data).toBeUndefined()
    expect(client.getQueryData<EvaluationStatusResponse>(scanKeys.evaluationStatus(SESSION))?.status).toBe('PENDING')
  })

  it('응답을 받지 못해도 POST를 다시 보내지 않고 상태 조회만 다시 하게 한다', async () => {
    signIn(client)
    client.setQueryData(scanKeys.evaluationStatus(SESSION), run())
    reply = () => new Error('network')
    await submit()
    expect(posts()).toHaveLength(1)
    expect(client.getQueryState(scanKeys.evaluationStatus(SESSION))?.isInvalidated).toBe(true)
  })

  it.each(['EVAL_004', 'EVAL_007', 'EVAL_008', 'EVAL_009'])('%s 상태 충돌은 상태를 다시 조회하게 하고 다시 보내지 않는다', async (code) => {
    signIn(client)
    client.setQueryData(scanKeys.evaluationStatus(SESSION), run())
    reply = () => failure(409, code)
    await submit()
    expect(posts()).toHaveLength(1)
    expect(client.getQueryState(scanKeys.evaluationStatus(SESSION))?.isInvalidated).toBe(true)
  })

  it('사서로 확인되지 않으면 보내지 않는다', async () => {
    signIn(client, { role: 'STUDENT_WORKER' as never })
    reply = () => ok({})
    await expect(submit()).resolves.toMatchObject({ status: 0 })
    expect(requests).toEqual([])
  })

  it('같은 회차의 재시도가 진행 중이면 두 번째 요청은 시작되지 않는다', async () => {
    signIn(client)
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    apiClient.defaults.adapter = async (config) => {
      await gate
      return { data: { success: true, data: run({ status: 'PENDING' }) }, status: 202, statusText: '', headers: {}, config }
    }
    const observer = new MutationObserver(client, retryEvaluationMutationOptions(client, SESSION))
    const first = observer.mutate({ formSession: readAuthSession()?.key ?? null })
    expect(client.isMutating({ mutationKey: scanKeys.evaluationRetry(SESSION), exact: true })).toBe(1)
    release()
    await first
  })
})

describe('완료 뒤 갱신', () => {
  it('폐기 검토 후보·평가 상세·조치·홈 조회를 무효화한다. 상태 조회는 건드리지 않는다', async () => {
    const keys = [
      scanKeys.disposalCandidates(SESSION),
      scanKeys.disposalCandidatesByShelf(SESSION),
      scanKeys.disposalCandidates(9),
      disposalKeys.bookEvaluation(SESSION, 1),
      disposalKeys.allOf(undefined, 'A'),
      ['home', 'disposalCount', SESSION],
    ] as const
    for (const key of keys) client.setQueryData(key, {})
    client.setQueryData(scanKeys.evaluationStatus(SESSION), run())
    client.setQueryData(scanKeys.session(SESSION), {})
    await invalidateAfterEvaluationEnd(client, SESSION)
    for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true)
    expect(client.getQueryState(scanKeys.evaluationStatus(SESSION))?.isInvalidated).toBe(false)
  })
})
