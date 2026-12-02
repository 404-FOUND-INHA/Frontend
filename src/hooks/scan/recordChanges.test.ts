import { MutationObserver, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { InternalAxiosRequestConfig } from 'axios'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiClient, setAuthExpiredHandler } from '@/api/client'
import { clearTokens } from '@/auth/tokenStore'
import {
  createConditionReportMutationOptions,
  useConditionReportAttempt,
  useCreateConditionReport,
} from '@/hooks/book/useConditionReports'
import { bookKeys } from '@/hooks/book/queryKeys'
import { disposalKeys } from '@/hooks/disposal/useDisposalDecisions'
import { queryClient as appQueryClient } from '@/lib/queryClient'
import { fail, fakeAdapter, ok, type FakeReply, type RecordedRequest } from '@/test/fakeAdapter'
import { memoryStorage } from '@/test/memoryStorage'
import { fakeAccessToken, signIn, storeTokens } from '@/test/scanAuth'
import type { UserRole } from '@/types/auth'
import { readAuthSession } from './authSession'
import { runChangeOnce } from './changeOnce'
import { discardRemovedSession, invalidateAfterFinalize } from './invalidate'
import { OFFLINE_CODE, PERMISSION_UNVERIFIED_CODE, SESSION_STATE_UNVERIFIED_CODE } from './mutationGuard'
import { scanKeys } from './queryKeys'
import { recordMissingReviewMutationOptions, useRecordMissingReview } from './useRecordMissingReview'
import {
  deleteReviewMutationOptions,
  saveReviewMutationOptions,
  useDeleteReview,
  useSaveReview,
} from './useReviewMutations'

// 검토 저장·취소, 소재불명 확인, 오손 기록의 전송 보호와 캐시 갱신 (http 모드)

const REFRESH = '/api/auth/refresh'
const SESSION = 2
const originalAdapter = apiClient.defaults.adapter
let client: QueryClient
let requests: RecordedRequest[]
let reply: (request: RecordedRequest) => FakeReply | Error

const settle = () => new Promise((resolve) => setTimeout(resolve, 20))
const changes = () => requests.filter((r) => r.method !== 'GET' && r.url !== REFRESH)
const refreshed = () => ok({ accessToken: fakeAccessToken({ sub: '1', sid: 's1' }, 1), refreshToken: 'refresh-s1-1' })

type Kind = '검토 저장' | '검토 취소' | '소재불명 확인' | '오손 기록'

function observerOf(kind: Kind, formSession = readAuthSession()?.key ?? null) {
  switch (kind) {
    case '검토 저장': {
      const options = () => saveReviewMutationOptions(client, SESSION, 11)
      const o = new MutationObserver(client, options())
      return {
        run: () => o.mutate({ formSession, body: { action: 'EXCLUDE' } }),
        rerender: () => o.setOptions(options()),
        key: scanKeys.reviewChange(SESSION, 11),
      }
    }
    case '검토 취소': {
      const options = () => deleteReviewMutationOptions(client, SESSION, 11)
      const o = new MutationObserver(client, options())
      return {
        run: () => o.mutate({ formSession, body: undefined }),
        rerender: () => o.setOptions(options()),
        key: scanKeys.reviewChange(SESSION, 11),
      }
    }
    case '소재불명 확인': {
      const options = () => recordMissingReviewMutationOptions(client, SESSION, 4)
      const o = new MutationObserver(client, options())
      return {
        // 「찾음」은 도서를 바꾸므로 사서만 보낸다. 이 종류는 그 밖의 확인 결과로 권한과 갱신 범위를 확인한다.
        run: () => o.mutate({ formSession, body: { status: 'NOT_FOUND' } }),
        rerender: () => o.setOptions(options()),
        key: scanKeys.missingReview(4),
      }
    }
    case '오손 기록': {
      const options = () => createConditionReportMutationOptions(client, 3)
      const o = new MutationObserver(client, options())
      return {
        run: () => o.mutate({ formSession, body: { conditionType: 'TORN', severity: 'LOW' } }),
        rerender: () => o.setOptions(options()),
        key: bookKeys.createConditionReport(3),
      }
    }
  }
}
const KINDS: Kind[] = ['검토 저장', '검토 취소', '소재불명 확인', '오손 기록']
const run = (kind: Kind, formSession?: string | null) =>
  observerOf(kind, formSession ?? readAuthSession()?.key ?? null)
    .run()
    .then(
      () => 'ok' as const,
      (e: unknown) => e,
    )

/** 화면을 한 번 렌더링해 훅의 결과를 받는다. 받은 run은 렌더링 뒤에도 부를 수 있다. */
function renderHook<T>(use: () => T): T {
  let seen: T | undefined
  function Probe() {
    seen = use()
    return null
  }
  renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Probe)))
  return seen as T
}

/** 화면을 새로 연 것처럼 훅으로 마지막 오손 등록 시도를 읽는다. */
const attempt = () => renderHook(() => useConditionReportAttempt(3))

function login(role: UserRole = 'LIBRARIAN') {
  signIn(client, { sub: '1', sid: 's1', role })
  client.setQueryData(scanKeys.session(SESSION), { id: SESSION, status: 'REVIEW' })
}

beforeEach(() => {
  vi.stubEnv('VITE_API_MODE', 'http')
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('sessionStorage', memoryStorage())
  client = new QueryClient({ defaultOptions: appQueryClient.getDefaultOptions() })
  client.mount()
  reply = () => ok({})
  const fake = fakeAdapter((request) => reply(request))
  apiClient.defaults.adapter = fake.adapter
  requests = fake.requests
  setAuthExpiredHandler(() => {})
  login()
})

afterEach(() => {
  onlineManager.setOnline(true)
  client.unmount()
  client.clear()
  clearTokens()
  apiClient.defaults.adapter = originalAdapter
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe.each(KINDS)('%s: 로그인 세션 보호', (kind) => {
  it('같은 로그인이면 보내고, 401 뒤 토큰을 재발급해 한 번 다시 보낸다', async () => {
    let first = true
    reply = ({ url }) => {
      if (url === REFRESH) return refreshed()
      if (!first) return ok({})
      first = false
      return fail(401, 'COMMON_004')
    }
    await expect(run(kind)).resolves.toBe('ok')

    expect(changes()).toHaveLength(2)
    expect(changes()[1].authorization).not.toBe(changes()[0].authorization)
    // 전송 확인을 다시 거쳐도 본문은 같다.
    expect(changes()[1].data).toEqual(changes()[0].data)
  })

  it('401 처리 사이에 다른 계정으로 바뀌면 다시 보내지 않는다', async () => {
    reply = ({ url }) => {
      if (url === REFRESH) return ok({ accessToken: fakeAccessToken({ sub: '2', sid: 'b' }, 1), refreshToken: 'refresh-b-1' })
      storeTokens({ sub: '2', sid: 'b' })
      return fail(401, 'COMMON_004')
    }
    // 공통 클라이언트가 먼저 막는다: 새 계정의 토큰으로 재발급하지도, 다시 보내지도 않는다. 서버가 거절한 401이 그대로 나온다.
    await expect(run(kind)).resolves.toMatchObject({ status: 401 })
    expect(changes()).toHaveLength(1)
    expect(requests.filter((r) => r.url === REFRESH)).toHaveLength(0)
  })

  it('401 처리 사이에 로그아웃하면 다시 보내지 않는다', async () => {
    reply = () => {
      clearTokens()
      return fail(401, 'COMMON_004')
    }
    await expect(run(kind)).resolves.not.toBe('ok')
    expect(changes()).toHaveLength(1)
  })

  it('입력한 뒤 로그인이 바뀌었으면 처음부터 보내지 않는다', async () => {
    const formSession = readAuthSession()!.key
    signIn(client, { sub: '2', sid: 'b' })
    await expect(run(kind, formSession)).resolves.toMatchObject({ status: 0 })
    expect(changes()).toHaveLength(0)
  })

  it('확인 뒤 인증 헤더를 붙이기 전에 계정이 바뀌어도 보내지 않는다', async () => {
    const swap = apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
      storeTokens({ sub: '2', sid: 'b' })
      return config
    })
    const result = await run(kind)
    apiClient.interceptors.request.eject(swap)

    expect(result).toMatchObject({ status: 0, code: PERMISSION_UNVERIFIED_CODE })
    expect(changes()).toHaveLength(0)
  })

  it('오프라인이면 보관하지 않고 바로 실패한다', async () => {
    onlineManager.setOnline(false)
    await expect(run(kind)).resolves.toMatchObject({ code: OFFLINE_CODE })
    onlineManager.setOnline(true)
    await settle()
    expect(changes()).toHaveLength(0)
  })

  it('결과를 알 수 없으면 다시 보내지 않는다', async () => {
    reply = ({ method }) => (method === 'GET' ? ok([]) : new Error('Network Error'))
    await expect(run(kind)).resolves.not.toBe('ok')
    await settle()
    expect(changes()).toHaveLength(1)
  })

  it('같은 대상의 변경이 진행 중이면 보내지 않는다', async () => {
    const { run: send, key } = observerOf(kind)
    let started: Promise<unknown> | undefined
    expect(runChangeOnce(client, key, () => (started = send()))).toBe(true)
    expect(runChangeOnce(client, key, () => void send())).toBe(false)
    await started
    expect(changes()).toHaveLength(1)
  })
})

describe('권한과 회차 상태', () => {
  it('검토는 사서만, 소재불명 확인과 오손 기록은 근로생도 보낸다', async () => {
    login('STUDENT_WORKER')
    await expect(run('검토 저장')).resolves.toMatchObject({ code: PERMISSION_UNVERIFIED_CODE })
    await expect(run('소재불명 확인')).resolves.toBe('ok')
    await expect(run('오손 기록')).resolves.toBe('ok')
    expect(changes()).toHaveLength(2)
  })

  it('소재불명 「찾음」은 도서를 바꾸므로 근로생은 보내지 않고, 사서는 도서가 들어간 조회도 다시 받게 한다', async () => {
    const found = () =>
      new MutationObserver(client, recordMissingReviewMutationOptions(client, SESSION, 4))
        .mutate({ formSession: readAuthSession()?.key ?? null, body: { status: 'FOUND' } })
        .then(
          () => 'ok' as const,
          (e: unknown) => e,
        )
    login('STUDENT_WORKER')
    await expect(found()).resolves.toMatchObject({ code: PERMISSION_UNVERIFIED_CODE })
    expect(changes()).toHaveLength(0)

    login('LIBRARIAN')
    const keys = [scanKeys.allShelfObservations(), scanKeys.allDisposalCandidates(), scanKeys.allShelves(), ['home', 'x']] as const
    for (const key of keys) client.setQueryData([...key], {})
    await expect(found()).resolves.toBe('ok')
    for (const key of keys) expect(client.getQueryState([...key])?.isInvalidated).toBe(true)
  })

  it.each<[string, () => void]>([
    ['회차를 받지 않음', () => client.removeQueries({ queryKey: scanKeys.session(SESSION) })],
    ['확정된 회차', () => client.setQueryData(scanKeys.session(SESSION), { id: SESSION, status: 'COMPLETED' })],
    ['상태가 바뀌었을 수 있음', () => void client.invalidateQueries({ queryKey: scanKeys.session(SESSION), refetchType: 'none' })],
  ])('검토: %s이면 보내지 않는다', async (_label, arrange) => {
    arrange()
    await expect(run('검토 저장')).resolves.toMatchObject({ code: SESSION_STATE_UNVERIFIED_CODE })
    expect(changes()).toHaveLength(0)
  })

  it('검토 저장이 진행 중이면 같은 관측의 취소를 보내지 않는다', async () => {
    const save = observerOf('검토 저장')
    const started = save.run()
    expect(runChangeOnce(client, observerOf('검토 취소').key, () => {})).toBe(false)
    await started
  })
})

describe('캐시 갱신', () => {
  const watched = {
    reviews: scanKeys.reviews(SESSION),
    allReviews: scanKeys.allReviews(SESSION),
    otherReviews: scanKeys.reviews(9),
    observation: scanKeys.observation(SESSION, 11),
    analysis: scanKeys.analysis(SESSION),
    missing: scanKeys.allMissingCandidates(SESSION),
    disposal: scanKeys.disposalCandidates(SESSION),
    evaluation: disposalKeys.bookEvaluation(SESSION, 3),
    book: bookKeys.detail(3),
    reports: bookKeys.conditionReports(3),
    otherReports: bookKeys.conditionReports(8),
  }
  const seed = () => Object.values(watched).forEach((key) => client.setQueryData(key, {}))
  const stale = () =>
    Object.entries(watched)
      .filter(([, key]) => client.getQueryState(key)?.isInvalidated)
      .map(([name]) => name)

  it.each<[Kind, string[]]>([
    ['검토 저장', ['reviews', 'allReviews']],
    ['검토 취소', ['reviews', 'allReviews']],
    ['소재불명 확인', ['missing']],
    ['오손 기록', ['reports']],
  ])('%s에 성공하면 해당 조회만 다시 받게 한다', async (kind, expected) => {
    seed()
    await run(kind)
    expect(stale()).toEqual(expected)
  })

  it('검토의 결과를 알 수 없으면 받아 둔 검토 결과를 버린다', async () => {
    seed()
    reply = () => fail(503, 'COMMON_999')
    await run('검토 저장')
    await settle()
    expect([watched.reviews, watched.allReviews].map((key) => client.getQueryData(key))).toEqual([undefined, undefined])
    expect(client.getQueryData(watched.otherReviews)).toEqual({})
    expect(stale()).toEqual([])
  })

  it.each<[Kind, string[]]>([
    ['소재불명 확인', ['missing']],
    ['오손 기록', ['reports']],
  ])('%s의 결과를 알 수 없어도 같은 조회를 다시 받게 한다', async (kind, expected) => {
    seed()
    reply = () => fail(503, 'COMMON_999')
    await run(kind)
    await settle()
    expect(stale()).toEqual(expected)
  })

  it('중복 확정 거절은 검토 조회와 그 관측을, 회차 상태 거절은 회차까지 다시 받게 한다', async () => {
    seed()
    reply = () => fail(409, 'REVIEW_004')
    await run('검토 저장')
    await settle()
    expect(stale()).toEqual(['reviews', 'allReviews', 'observation'])

    seed()
    login()
    reply = () => fail(409, 'REVIEW_002')
    await run('검토 저장')
    await settle()
    expect(client.getQueryState(scanKeys.session(SESSION))?.isInvalidated).toBe(true)
  })

  it('보내지 않은 요청은 캐시를 바꾸지 않는다', async () => {
    seed()
    onlineManager.setOnline(false)
    await run('소재불명 확인')
    await settle()
    expect(stale()).toEqual([])
  })

  it('회차 확정은 도서와 평가 근거 상세도 다시 받게 한다', async () => {
    seed()
    await invalidateAfterFinalize(client, { sessionId: SESSION, status: 'COMPLETED', finalizedAt: 'x' } as never)
    expect(stale()).toEqual(expect.arrayContaining(['evaluation', 'book', 'reports']))
  })

  it('삭제한 회차의 평가 근거는 지우고, 오손 기록은 다시 받게 한다', async () => {
    seed()
    await discardRemovedSession(client, SESSION)
    await settle()
    expect(client.getQueryData(watched.evaluation)).toBeUndefined()
    expect(stale()).toEqual(expect.arrayContaining(['reports', 'otherReports']))
  })
})

describe('결과를 알 수 없는 오손 기록', () => {
  it('미확인으로 구분해 남기고, 거절은 미확인이 아니다', async () => {
    reply = ({ method }) => (method === 'GET' ? ok([]) : new Error('Network Error'))
    await run('오손 기록')
    expect(attempt().unknownAttempt).toMatchObject({ status: 'error', body: { conditionType: 'TORN' } })

    reply = () => fail(404, 'BOOK_001')
    await run('오손 기록')
    expect(attempt()).toMatchObject({ latest: { status: 'error' }, unknownAttempt: undefined })
    expect(client.getMutationCache().findAll({ mutationKey: bookKeys.createConditionReport(3) })).toHaveLength(1)
  })

  it('다른 로그인에는 보이지 않는다', async () => {
    reply = () => new Error('Network Error')
    await run('오손 기록')
    signIn(client, { sub: '2', sid: 'b' })
    expect(attempt()).toEqual({ latest: undefined, unknownAttempt: undefined })
  })
})

const OTHER = { sub: '2', sid: 'b' } as const
const storedTokens = (account: { sub: string; sid: string }, issued = 0) =>
  JSON.stringify({ accessToken: fakeAccessToken(account, issued), refreshToken: `refresh-${account.sid}-${issued}` })
const failNextSave = () =>
  vi.spyOn(sessionStorage, 'setItem').mockImplementationOnce(() => {
    throw new Error('quota')
  })

describe.each(KINDS)('%s: 제출 당시의 로그인 고정', (kind) => {
  it('대기 중에 다음 렌더가 옵션을 바꾸고 계정이 바뀌어도 보내지 않는다', async () => {
    const target = observerOf(kind)
    const result = target.run().catch((e: unknown) => e)
    signIn(client, OTHER)
    target.rerender()

    await expect(result).resolves.toMatchObject({ status: 0, code: PERMISSION_UNVERIFIED_CODE })
    expect(changes()).toHaveLength(0)
  })

  it('401 대기 중에 옵션과 계정이 바뀌어도 다시 보내지 않는다', async () => {
    const target = observerOf(kind)
    reply = ({ url }) => {
      if (url === REFRESH) return ok({ accessToken: fakeAccessToken(OTHER, 1), refreshToken: 'refresh-b-1' })
      signIn(client, OTHER)
      target.rerender()
      return fail(401, 'COMMON_004')
    }

    await expect(target.run()).rejects.toMatchObject({ status: 401 })
    expect(changes()).toHaveLength(1)
    expect(requests.filter((r) => r.url === REFRESH)).toHaveLength(0)
  })

  const useRun = (formSession: string) => {
    const review = useSaveReview(SESSION, 11, formSession)
    const cancel = useDeleteReview(SESSION, 11, formSession)
    const missing = useRecordMissingReview(SESSION, 4, formSession)
    const report = useCreateConditionReport(3, formSession)
    return {
      '검토 저장': () => review.run({ action: 'EXCLUDE' }, async () => {}),
      '검토 취소': () => cancel.run(async () => {}),
      '소재불명 확인': () => missing.run({ status: 'FOUND' }),
      '오손 기록': () => report.run({ conditionType: 'TORN', severity: 'LOW' }),
    }[kind]
  }

  it('훅은 화면이 넘긴 로그인으로만 보낸다', async () => {
    const formSession = readAuthSession()!.key
    const send = renderHook(() => useRun(formSession))
    send()
    await settle()
    expect(changes()).toHaveLength(1)

    signIn(client, OTHER)
    send()
    await settle()
    expect(changes()).toHaveLength(1)
  })
})

describe.each(KINDS)('%s: 메모리와 브라우저 저장소의 로그인', (kind) => {
  /** 저장에 실패해 A의 토큰이 메모리에만 남은 상태 */
  function memoryOnly() {
    failNextSave()
    login()
    expect(sessionStorage.getItem('libsync:auth')).toBeNull()
  }
  const blockedResult = { status: 0, code: PERMISSION_UNVERIFIED_CODE }

  it('다른 탭이 다른 계정을 저장했으면 보내지 않는다', async () => {
    memoryOnly()
    localStorage.setItem('libsync:auth', storedTokens(OTHER))
    await expect(run(kind)).resolves.toMatchObject(blockedResult)
    expect(changes()).toHaveLength(0)
  })

  it('저장된 토큰이 없어 확인할 수 없으면 보내지 않는다', async () => {
    memoryOnly()
    await expect(run(kind)).resolves.toMatchObject(blockedResult)
    expect(changes()).toHaveLength(0)
  })

  it('저장소를 읽지 못하면 보내지 않는다', async () => {
    memoryOnly()
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    await expect(run(kind)).resolves.toMatchObject(blockedResult)
    expect(changes()).toHaveLength(0)
  })

  it('저장된 토큰이 같은 로그인에서 재발급한 것이면 보낸다', async () => {
    memoryOnly()
    localStorage.setItem('libsync:auth', storedTokens({ sub: '1', sid: 's1' }, 7))
    await expect(run(kind)).resolves.toBe('ok')
    expect(changes()).toHaveLength(1)
  })

  it('401 재전송 직전에 저장소가 다른 계정이 됐으면 다시 보내지 않는다', async () => {
    reply = ({ url }) => {
      if (url !== REFRESH) return fail(401, 'COMMON_004')
      failNextSave() // 재발급한 토큰은 메모리에만 남는다
      return refreshed()
    }
    let sends = 0
    const otherTab = apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
      if (config.url !== REFRESH && ++sends === 2) localStorage.setItem('libsync:auth', storedTokens(OTHER))
      return config
    })
    const result = await run(kind)
    apiClient.interceptors.request.eject(otherTab)

    expect(sends).toBe(2)
    expect(result).toMatchObject(blockedResult)
    expect(changes()).toHaveLength(1)
  })
})

describe('오손 기록의 로그인 귀속', () => {
  const submit = (formSession: string, severity: 'LOW' | 'HIGH' = 'LOW') =>
    new MutationObserver(client, createConditionReportMutationOptions(client, 3))
      .mutate({ formSession, body: { conditionType: 'TORN', severity } })
      .catch((e: unknown) => e)
  const records = () => client.getMutationCache().findAll({ mutationKey: bookKeys.createConditionReport(3) })
  const lost = () => new Error('Network Error')

  /** A로 입력을 받은 뒤 B로 로그인해, B의 결과 미확인 기록을 만든다. */
  async function otherUnknown() {
    const stale = readAuthSession()!.key
    signIn(client, OTHER)
    reply = (request) => (request.method === 'GET' ? ok([]) : lost())
    await submit(readAuthSession()!.key, 'HIGH')
    return stale
  }

  it('오래된 폼의 제출은 다른 계정의 기록을 지우거나 그 화면에 실패를 남기지 않는다', async () => {
    const stale = await otherUnknown()
    await submit(stale)

    expect(changes()).toHaveLength(1)
    expect(attempt().unknownAttempt).toMatchObject({ body: { severity: 'HIGH' } })
    expect(records()).toHaveLength(2)
  })

  it('다른 계정에 기록이 없으면 막힌 제출은 보이지 않는다', async () => {
    const stale = readAuthSession()!.key
    signIn(client, OTHER)
    await submit(stale)
    expect(attempt()).toEqual({ latest: undefined, unknownAttempt: undefined })
  })

  it.each<[string, () => FakeReply | Error]>([
    ['성공', () => ok({})],
    ['거절', () => fail(404, 'BOOK_001')],
    ['결과 미확인', lost],
  ])('계정이 바뀐 뒤 끝난 요청(%s)의 콜백은 새 계정의 기록을 바꾸지 않는다', async (_label, answer) => {
    const first = await otherUnknown()
    login() // 다시 A
    const formSession = readAuthSession()!.key
    expect(formSession).toBe(first)
    reply = (request) => {
      if (request.method === 'GET') return ok([])
      signIn(client, OTHER) // 응답이 오기 전에 B로 바뀐다
      return answer()
    }
    await submit(formSession)

    expect(attempt().unknownAttempt).toMatchObject({ body: { severity: 'HIGH' } })
    expect(records()).toHaveLength(2)
  })

  it('미확인 뒤에 다른 회차의 제출이 막혀도 미확인 요청의 본문과 오류를 그대로 돌려준다', async () => {
    const formSession = readAuthSession()!.key
    const submitFor = (scanSessionId: number) =>
      new MutationObserver(client, createConditionReportMutationOptions(client, 3))
        .mutate({ formSession, body: { conditionType: 'TORN', severity: 'LOW', scanSessionId } })
        .catch((e: unknown) => e)
    reply = (request) => (request.method === 'GET' ? ok([]) : fail(503, 'COMMON_999'))
    await submitFor(17)
    onlineManager.setOnline(false)
    await submitFor(29)
    await submitFor(31)

    const { latest, unknownAttempt } = attempt()
    expect(latest).toMatchObject({ body: { scanSessionId: 31 }, error: { status: 0, code: OFFLINE_CODE } })
    expect(unknownAttempt).toMatchObject({
      body: { scanSessionId: 17 },
      error: { status: 503, code: 'COMMON_999' },
    })
    expect(changes()).toHaveLength(1)
  })

  it.each<[string, () => void]>([
    ['오프라인', () => onlineManager.setOnline(false)],
    ['저장소의 계정이 다름', () => {
      failNextSave()
      login()
      localStorage.setItem('libsync:auth', storedTokens(OTHER))
    }],
  ])('%s이라 보내지 못한 시도는 같은 계정의 결과 미확인을 지우지 않는다', async (_label, block) => {
    const formSession = readAuthSession()!.key
    reply = (request) => (request.method === 'GET' ? ok([]) : lost())
    await submit(formSession, 'HIGH')
    block()
    await submit(formSession)

    expect(changes()).toHaveLength(1)
    expect(attempt().latest).toMatchObject({ error: { status: 0 } })
    expect(attempt().unknownAttempt).toMatchObject({ body: { severity: 'HIGH' }, error: { message: 'Network Error' } })
    expect(records()).toHaveLength(2)

    // 서버까지 간 다음 시도는 지난 기록을 대신한다.
    onlineManager.setOnline(true)
    login()
    reply = () => ok({})
    await submit(formSession)
    expect(attempt()).toMatchObject({ latest: { status: 'success' }, unknownAttempt: undefined })
    expect(records()).toHaveLength(1)
  })
})
