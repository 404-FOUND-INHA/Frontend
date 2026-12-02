import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getScanStore } from '@/mocks/scan/store'
import { fail, fakeAdapter, ok, type FakeReply, type RecordedRequest } from '@/test/fakeAdapter'
import { ApiError, ERROR_CODE } from './ApiError'
import { getBook, searchBooks } from './books'
import { apiClient } from './client'
import { getObservationDetail, getScanAnalysis, getShelfObservations } from './scanAnalysis'
import { getDisposalCandidates, getDisposalCandidatesByShelf, getMissingCandidates } from './scanResults'
import { getScanReviews } from './scanReviews'
import {
  createScanSession,
  finalizeScanSession,
  getActionSummary,
  getScanRooms,
  getScanSession,
  getScanSessions,
} from './scanSessions'
import { getShelf, getShelves } from './shelves'

// 장서점검·서가 데이터 접근 함수의 http 모드: Backend 계약대로 요청하고, Mock 저장소를 쓰지 않는지 확인한다.

vi.mock('@/mocks/scan/store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/mocks/scan/store')>()
  return { ...actual, getScanStore: vi.fn(actual.getScanStore) }
})

const createBody = { sessionName: '1차 점검', zone: '인문과학정보실', plannedStartDate: '2026-12-01' }

/** 조회 함수: [이름, 호출, 경로, 쿼리 문자열] */
const READS: [string, () => Promise<unknown>, string, string][] = [
  ['getScanRooms', () => getScanRooms(), '/api/scan-sessions/rooms', ''],
  ['getScanSessions', () => getScanSessions(), '/api/scan-sessions', ''],
  [
    'getScanSessions(필터)',
    () => getScanSessions({ status: ['IN_PROGRESS', 'REVIEW'], page: 0, size: 100 }),
    '/api/scan-sessions',
    '?status=IN_PROGRESS&status=REVIEW&page=0&size=100',
  ],
  ['getScanSession', () => getScanSession(7), '/api/scan-sessions/7', ''],
  ['getScanAnalysis', () => getScanAnalysis(7), '/api/scan-sessions/7/analysis', ''],
  ['getShelfObservations', () => getShelfObservations(7, 3), '/api/scan-sessions/7/shelves/3/observations', ''],
  ['getObservationDetail', () => getObservationDetail(7, 11), '/api/scan-sessions/7/observations/11', ''],
  ['getScanReviews', () => getScanReviews(7), '/api/scan-sessions/7/reviews', ''],
  [
    'getScanReviews(필터)',
    () => getScanReviews(7, { shelfId: 3, reviewed: false, page: 1, size: 20 }),
    '/api/scan-sessions/7/reviews',
    '?shelfId=3&reviewed=false&page=1&size=20',
  ],
  [
    'getMissingCandidates',
    () => getMissingCandidates(7, { status: 'PENDING', page: 0, size: 100 }),
    '/api/scan-sessions/7/missing-candidates',
    '?status=PENDING&page=0&size=100',
  ],
  [
    'getDisposalCandidates',
    () => getDisposalCandidates(7, { page: 2, size: 20 }),
    '/api/scan-sessions/7/disposal-candidates',
    '?page=2&size=20',
  ],
  [
    'getDisposalCandidatesByShelf',
    () => getDisposalCandidatesByShelf(7),
    '/api/scan-sessions/7/disposal-candidates/by-shelf',
    '',
  ],
  ['getShelves', () => getShelves(), '/api/shelves', ''],
  [
    'getShelves(필터)',
    () => getShelves({ zone: 'A', includeInactive: true }),
    '/api/shelves',
    '?zone=A&includeInactive=true',
  ],
  ['searchBooks', () => searchBooks('  A&B  ', 1), '/api/books', '?keyword=A%26B&page=1&size=20'],
  ['getBook', () => getBook(42), '/api/books/42', ''],
  ['getShelf', () => getShelf(3), '/api/shelves/3', ''],
]

const originalAdapter = apiClient.defaults.adapter

function serve(reply: (request: RecordedRequest) => FakeReply | Error) {
  const fake = fakeAdapter(reply)
  apiClient.defaults.adapter = fake.adapter
  return fake.requests
}

const rejection = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error('거부되어야 합니다')
    },
    (error: unknown) => error,
  )

beforeEach(() => {
  vi.mocked(getScanStore).mockClear()
})

afterEach(() => {
  vi.unstubAllEnvs()
  apiClient.defaults.adapter = originalAdapter
})

describe('http 모드', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_API_MODE', 'http')
  })

  it.each(READS)('%s: GET 경로·쿼리를 보내고 data만 돌려준다', async (_name, call, url, query) => {
    const requests = serve(() => ok({ marker: url }))

    await expect(call()).resolves.toEqual({ marker: url })
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({ method: 'GET', url, query })
    expect(requests[0].data).toBeUndefined()
    expect(getScanStore).not.toHaveBeenCalled()
  })

  it('createScanSession: POST 본문을 그대로 보낸다', async () => {
    const requests = serve(() => ({ status: 201, data: { success: true, data: { id: 9 } } }))

    await expect(createScanSession(createBody)).resolves.toEqual({ id: 9 })
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({ method: 'POST', url: '/api/scan-sessions' })
    expect(requests[0].data).toStrictEqual(createBody)
    expect(getScanStore).not.toHaveBeenCalled()
  })

  const CALLS: [string, () => Promise<unknown>][] = [
    ...READS.map(([name, call]): [string, () => Promise<unknown>] => [name, call]),
    ['createScanSession', () => createScanSession(createBody)],
  ]

  it.each(CALLS)('%s: 오류 응답은 ApiError로 거부하고 Mock으로 대체하지 않는다', async (_name, call) => {
    serve(() => fail(404, ERROR_CODE.SCAN_SESSION_NOT_FOUND, '없음'))
    const error = await rejection(call())

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 404, code: ERROR_CODE.SCAN_SESSION_NOT_FOUND, errors: [] })
    expect(getScanStore).not.toHaveBeenCalled()
  })

  it.each(CALLS)('%s: 응답 없는 실패는 원래 오류로 거부하고 Mock으로 대체하지 않는다', async (_name, call) => {
    const requests = serve(() => new Error('Network Error'))
    const error = await rejection(call())

    expect(error).not.toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ message: 'Network Error' })
    expect(requests).toHaveLength(1) // 데이터 접근 계층은 다시 보내지 않는다
    expect(getScanStore).not.toHaveBeenCalled()
  })

  it('finalizeScanSession·getActionSummary: 계약의 경로로 보내고 실패를 Mock으로 대신하지 않는다', async () => {
    const requests = serve((request) => (request.method === 'GET' ? ok({ finalizable: false }) : fail(409, 'SCAN_013')))
    await expect(getActionSummary(3)).resolves.toStrictEqual({ finalizable: false })
    const error = await rejection(finalizeScanSession(3))

    expect(error).toMatchObject({ status: 409, code: ERROR_CODE.SCAN_MISPLACEMENT_INCOMPLETE })
    expect(requests.map((r) => [r.method, r.url, r.data])).toStrictEqual([
      ['GET', '/api/scan-sessions/3/action-summary', undefined],
      ['POST', '/api/scan-sessions/3/finalize', undefined],
    ])
    expect(getScanStore).not.toHaveBeenCalled()
  })
})

describe('mock 모드', () => {
  it.each([undefined, 'mock', 'HTTP'])('VITE_API_MODE=%s이면 요청을 보내지 않고 Mock 저장소를 쓴다', async (mode) => {
    vi.stubEnv('VITE_API_MODE', mode)
    const requests = serve(() => new Error('요청하면 안 됩니다'))

    await getScanRooms()
    await getScanSessions()
    await getShelves()

    expect(requests).toHaveLength(0)
    expect(getScanStore).toHaveBeenCalledTimes(3)
  })
})
