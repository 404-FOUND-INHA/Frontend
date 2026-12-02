import { MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { clearTokens } from '@/auth/tokenStore'
import { queryClient as appQueryClient } from '@/lib/queryClient'
import { fail, fakeAdapter, ok, type FakeReply, type RecordedRequest } from '@/test/fakeAdapter'
import { memoryStorage } from '@/test/memoryStorage'
import { signIn } from '@/test/scanAuth'
import type { ReviewResult } from '@/types/scan/review'
import { readAuthSession, scanMeQueryOptions } from './authSession'
import { runChangeOnce } from './changeOnce'
import { PERMISSION_UNVERIFIED_CODE, SESSION_STATE_UNVERIFIED_CODE } from './mutationGuard'
import { scanKeys } from './queryKeys'
import {
  assertReviewUnchanged,
  REVIEW_ABANDONED_CODE,
  REVIEW_STALE_CODE,
  REVIEW_UNVERIFIED_CODE,
  reviewBlocked,
  reviewKey,
} from './reviewPrecheck'
import { allScanReviewsQueryOptions } from './useAllScanReviews'
import { deleteReviewMutationOptions, saveReviewMutationOptions } from './useReviewMutations'

// 검토 저장·취소 직전의 서버 확인과, 결과를 알 수 없는 뒤의 지난 검토 결과 (http 모드)

const SESSION = 2
const SHELF = 6
const OBSERVATION = 11
const originalAdapter = apiClient.defaults.adapter
let client: QueryClient
let requests: RecordedRequest[]
let reply: (request: RecordedRequest) => FakeReply | Error

const review = (patch: Partial<ReviewResult> = {}): ReviewResult => ({
  reviewId: 7,
  action: 'IDENTIFY_BOOK',
  finalStatus: 'NORMAL',
  finalBook: { bookId: 3, registrationNo: 'R3', title: '서명', callNumber: '100' },
  comment: '메모',
  reviewerId: 1,
  reviewerName: '사서',
  reviewedAt: '2026-12-01T10:00:00',
  ...patch,
})
const page = (items: unknown[], index = 0, totalPages = 1) =>
  ok({
    summary: { totalRequired: 1, reviewed: 0, remaining: 1 },
    items: { content: items, page: index, size: 100, totalElements: items.length, totalPages },
  })
/** 서버의 지금 검토 기록 */
const server = (current: ReviewResult | null) => page([{ observationId: OBSERVATION, review: current }])
const reads = () => requests.filter((r) => r.method === 'GET')
const changes = () => requests.filter((r) => r.method !== 'GET')
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

type Kind = '저장' | '취소'
const KINDS: Kind[] = ['저장', '취소']

function submit(kind: Kind, base: ReviewResult | null, afterCheck: () => void = () => {}) {
  const formSession = readAuthSession()!.key
  const precondition = async () => {
    await assertReviewUnchanged(SESSION, SHELF, OBSERVATION, base)
    afterCheck()
  }
  const result =
    kind === '저장'
      ? new MutationObserver(client, saveReviewMutationOptions(client, SESSION, OBSERVATION)).mutate({
          formSession,
          body: { action: 'EXCLUDE' },
          precondition,
        })
      : new MutationObserver(client, deleteReviewMutationOptions(client, SESSION, OBSERVATION)).mutate({
          formSession,
          body: undefined,
          precondition,
        })
  return result.then(
    () => 'ok' as const,
    (error: unknown) => error,
  )
}

beforeEach(() => {
  vi.stubEnv('VITE_API_MODE', 'http')
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('sessionStorage', memoryStorage())
  client = new QueryClient({ defaultOptions: appQueryClient.getDefaultOptions() })
  client.mount()
  reply = ({ method }) => (method === 'GET' ? server(review()) : ok({}))
  const fake = fakeAdapter((request) => reply(request))
  apiClient.defaults.adapter = fake.adapter
  requests = fake.requests
  signIn(client, { sub: '1', sid: 's1' })
  client.setQueryData(scanKeys.session(SESSION), { id: SESSION, status: 'REVIEW' })
})

afterEach(() => {
  client.unmount()
  client.clear()
  clearTokens()
  apiClient.defaults.adapter = originalAdapter
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe.each(KINDS)('검토 %s 직전의 확인', (kind) => {
  it('서버의 검토 기록이 입력을 받을 때와 같으면, 조회한 뒤에 보낸다', async () => {
    await expect(submit(kind, review())).resolves.toBe('ok')
    expect(requests.slice(0, 2).map((r) => r.method)).toEqual(['GET', kind === '저장' ? 'PUT' : 'DELETE'])
    expect(requests[0].query).toContain(`shelfId=${SHELF}`)
    expect(changes()).toHaveLength(1)
  })

  it.each<[string, ReviewResult | null, ReviewResult | null]>([
    ['등록', null, review()],
    ['처리 변경', review(), review({ action: 'EXCLUDE', finalStatus: 'EXCLUDED', finalBook: null })],
    ['메모 변경', review(), review({ comment: '다른 메모' })],
    ['다른 도서', review(), review({ finalBook: { bookId: 4, registrationNo: 'R4', title: 'x', callNumber: '1' } })],
    ['같은 내용의 재저장', review(), review({ reviewedAt: '2026-12-01T10:00:01' })],
    ['삭제', review(), null],
    ['삭제 뒤 다시 등록', review(), review({ reviewId: 8 })],
  ])('다른 곳에서 %s했으면 보내지 않고 지난 검토 결과를 버린다', async (_label, base, current) => {
    client.setQueryData(scanKeys.allReviews(SESSION), [{ observationId: OBSERVATION, review: base }])
    reply = ({ method }) => (method === 'GET' ? server(current) : ok({}))
    await expect(submit(kind, base)).resolves.toMatchObject({ status: 0, code: REVIEW_STALE_CODE })
    await settle()
    expect(changes()).toHaveLength(0)
    expect(client.getQueryData(scanKeys.allReviews(SESSION))).toBeUndefined()
  })

  it.each<[string, () => FakeReply | Error]>([
    ['응답 없음', () => new Error('Network Error')],
    ['서버 오류', () => fail(500, 'COMMON_999')],
    ['관측이 목록에 없음', () => page([])],
  ])('최신 결과를 확인하지 못하면(%s) 보내지 않는다', async (_label, answer) => {
    reply = answer
    await expect(submit(kind, review())).resolves.toMatchObject({ status: 0, code: REVIEW_UNVERIFIED_CODE })
    expect(changes()).toHaveLength(0)
  })

  it('없어진 회차의 거절은 그대로 알린다', async () => {
    reply = () => fail(404, 'SCAN_001')
    await expect(submit(kind, review())).resolves.toMatchObject({ status: 404, code: 'SCAN_001' })
    expect(changes()).toHaveLength(0)
  })

  it.each<[string, string, () => void]>([
    ['계정 변경', PERMISSION_UNVERIFIED_CODE, () => signIn(client, { sub: '2', sid: 'b' })],
    ['로그아웃', PERMISSION_UNVERIFIED_CODE, () => clearTokens()],
    [
      '권한 정보 사라짐',
      PERMISSION_UNVERIFIED_CODE,
      () => client.removeQueries({ queryKey: scanMeQueryOptions(readAuthSession()!.key).queryKey }),
    ],
    ['회차 확정', SESSION_STATE_UNVERIFIED_CODE, () => client.setQueryData(scanKeys.session(SESSION), { status: 'COMPLETED' })],
  ])('확인하는 동안 %s이(가) 있으면 보내지 않는다', async (_label, code, change) => {
    reply = ({ method }) => {
      if (method !== 'GET') return ok({})
      change()
      return server(review())
    }
    await expect(submit(kind, review())).resolves.toMatchObject({ status: 0, code })
    expect(changes()).toHaveLength(0)
  })

  it('확인하는 동안 입력 창이 사라지면 보내지 않는다', async () => {
    const abandoned = () => {
      throw reviewBlocked(REVIEW_ABANDONED_CODE)
    }
    await expect(submit(kind, review(), abandoned)).resolves.toMatchObject({ code: REVIEW_ABANDONED_CODE })
    expect(changes()).toHaveLength(0)
  })

  it('확인하는 중에는 같은 관측의 변경을 다시 시작하지 않는다', async () => {
    const started = submit(kind, review())
    expect(runChangeOnce(client, scanKeys.reviewChange(SESSION, OBSERVATION), () => {})).toBe(false)
    await started
    expect(changes()).toHaveLength(1)
  })
})

describe('검토 목록의 조회', () => {
  it('뒤 페이지의 관측도 찾는다', async () => {
    reply = ({ query }) =>
      query.includes('page=0') ? page([{ observationId: 99, review: null }], 0, 2) : page([{ observationId: OBSERVATION, review: null }], 1, 2)
    await expect(assertReviewUnchanged(SESSION, SHELF, OBSERVATION, null)).resolves.toBeUndefined()
    expect(reads()).toHaveLength(2)
  })

  it('도서의 서명 같은 원장 값의 변화는 검토의 변경이 아니다', () => {
    expect(reviewKey(review({ finalBook: { bookId: 3, registrationNo: 'R3', title: '바뀐 서명', callNumber: '200' } }))).toBe(
      reviewKey(review()),
    )
  })
})

describe('결과를 알 수 없는 뒤의 검토 결과', () => {
  it('다시 받기에 실패하면 지난 값을 남기지 않고, 다시 받기는 조회만 보낸다', async () => {
    const key = scanKeys.allReviews(SESSION)
    const list = () => page([{ observationId: OBSERVATION, shelfId: SHELF, review: null }])
    reply = list
    const observer = new QueryObserver(client, { ...allScanReviewsQueryOptions(SESSION), retry: false })
    const unsubscribe = observer.subscribe(() => {})
    await settle()
    expect(client.getQueryData(key)).toHaveLength(1)

    let sent = false
    reply = ({ method }) => {
      if (method !== 'GET') sent = true
      if (method !== 'GET') return new Error('Network Error')
      return sent ? new Error('Network Error') : list()
    }
    await submit('저장', null)
    await settle()

    expect(client.getQueryData(key)).toBeUndefined()
    expect(observer.getCurrentResult().status).toBe('error')

    reply = () => page([{ observationId: OBSERVATION, shelfId: SHELF, review: review() }])
    await client.refetchQueries({ queryKey: scanKeys.sessionReviews(SESSION), type: 'active' })
    expect(client.getQueryData(key)).toMatchObject([{ review: { reviewId: 7 } }])
    expect(changes()).toHaveLength(1)
    unsubscribe()
  })
})

describe('검토 기록의 비교', () => {
  it('시각의 밀리초 아래 자릿수 차이는 같은 기록으로 본다', () => {
    const saved = review({ reviewedAt: '2026-12-01T10:00:00.123456789' })
    expect(reviewKey(saved)).toBe(reviewKey(review({ reviewedAt: '2026-12-01T10:00:00.123457' })))
    expect(reviewKey(saved)).not.toBe(reviewKey(review({ reviewedAt: '2026-12-01T10:00:01.123456' })))
  })
})
