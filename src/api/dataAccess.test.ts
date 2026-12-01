import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fail, fakeAdapter, ok, type RecordedRequest } from '@/test/fakeAdapter'
import { ApiError } from './ApiError'
import { getBook, searchBooks } from './books'
import { apiClient } from './client'
import { createConditionReport, getConditionReports } from './conditionReports'
import { getEvaluationDetail, recordMissingCandidate } from './scanResults'
import { deleteScanReview, saveScanReview } from './scanReviews'

// 서가 조치·평가 근거에 쓰는 API의 요청 형식 (http 모드)

const originalAdapter = apiClient.defaults.adapter
let requests: RecordedRequest[]
let broken = false

beforeEach(() => {
  vi.stubEnv('VITE_API_MODE', 'http')
  broken = false
  const fake = fakeAdapter(() => (broken ? fail(404, 'EVAL_006') : ok({ marker: 1 })))
  apiClient.defaults.adapter = fake.adapter
  requests = fake.requests
})

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter
  vi.unstubAllEnvs()
})

const last = () => requests.at(-1)!

describe('조회', () => {
  it('경로가 계약과 같고 응답의 data를 돌려준다', async () => {
    await expect(getEvaluationDetail(5, 219)).resolves.toEqual({ marker: 1 })
    expect(last()).toMatchObject({ method: 'GET', url: '/api/scan-sessions/5/books/219/evaluation' })
    await getBook(3)
    expect(last()).toMatchObject({ method: 'GET', url: '/api/books/3' })
    await getConditionReports(3)
    expect(last()).toMatchObject({ method: 'GET', url: '/api/books/3/condition-reports' })
  })

  it('도서 검색 조건은 쿼리로 보내고 없는 조건은 보내지 않는다', async () => {
    await searchBooks({ keyword: '총류', lifecycleStatus: 'NORMAL', shelfId: 2, page: 1, size: 20 })
    expect(last().url).toBe('/api/books')
    const query = new URLSearchParams(last().query)
    expect(Object.fromEntries(query)).toEqual({ keyword: '총류', lifecycleStatus: 'NORMAL', shelfId: '2', page: '1', size: '20' })
  })

  it('오류 응답은 ApiError이고 Mock으로 대체하지 않는다', async () => {
    broken = true
    const error = await getEvaluationDetail(5, 219).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 404, code: 'EVAL_006' })
    expect(requests).toHaveLength(1)
  })
})

describe('변경', () => {
  it('경로, 메서드, 본문이 계약과 같다', async () => {
    await saveScanReview(2, 11, { action: 'IDENTIFY_BOOK', finalBookId: 7, comment: '확인' })
    expect(last()).toMatchObject({
      method: 'PUT',
      url: '/api/scan-sessions/2/observations/11/review',
      data: { action: 'IDENTIFY_BOOK', finalBookId: 7, comment: '확인' },
    })
    await deleteScanReview(2, 11)
    expect(last()).toMatchObject({ method: 'DELETE', url: '/api/scan-sessions/2/observations/11/review' })
    await recordMissingCandidate(4, { status: 'FOUND', note: null })
    expect(last()).toMatchObject({ method: 'PUT', url: '/api/missing-candidates/4/review', data: { status: 'FOUND', note: null } })
    await createConditionReport(3, { conditionType: 'STAIN', severity: 'LOW', scanSessionId: 5 })
    expect(last()).toMatchObject({
      method: 'POST',
      url: '/api/books/3/condition-reports',
      data: { conditionType: 'STAIN', severity: 'LOW', scanSessionId: 5 },
    })
  })
})
