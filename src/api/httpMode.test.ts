import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeAdapter, ok, type RecordedRequest } from '@/test/fakeAdapter'
import { getMe, getSignupZones, login, logout, signup } from './auth'
import { apiClient } from './client'
import { getDisposalDecisions } from './disposalDecisions'
import { getEvaluationSettings, previewEvaluationSettings, updateEvaluationSettings } from './evaluationSettings'
import {
  getHomeAnalysis,
  getHomeDisposalCount,
  getHomeMissingCount,
  getHomeReviewSummary,
  getHomeRooms,
  getHomeSessions,
} from './home'
import { getLibrarianRequests, reviewLibrarianRequest } from './users'

// http 모드에서 연동한 화면의 데이터 접근 계층이 Backend 계약대로 요청하고 응답을 읽는지 확인한다.

const originalAdapter = apiClient.defaults.adapter
let requests: RecordedRequest[]

beforeEach(() => {
  vi.stubEnv('VITE_API_MODE', 'http')
  const fake = fakeAdapter((req) => {
    if (req.url.endsWith('/reviews')) return ok({ summary: { totalRequired: 3, reviewed: 1, remaining: 2 }, items: {} })
    if (req.url.endsWith('/missing-candidates')) return ok({ content: [], page: 0, size: 1, totalElements: 4, totalPages: 4 })
    if (req.url.endsWith('/disposal-candidates')) return ok({ summary: { total: 9, disposalReview: 7, keep: 1, notEvaluable: 1 }, page: {} })
    return ok({ url: req.url })
  })
  apiClient.defaults.adapter = fake.adapter
  requests = fake.requests
})

afterEach(() => {
  vi.unstubAllEnvs()
  apiClient.defaults.adapter = originalAdapter
})

const last = () => requests[requests.length - 1]

describe('인증 API (http)', () => {
  it('로그인·회원가입·자료실·내 정보 경로와 본문', async () => {
    await login({ email: 'a@b.c', password: 'pw' })
    expect(last()).toMatchObject({ method: 'POST', url: '/api/auth/login', data: { email: 'a@b.c', password: 'pw' } })
    await signup({ email: 'a@b.c', password: 'password1', name: '가', requestedRole: 'LIBRARIAN', zone: 'Z' })
    expect(last()).toMatchObject({ method: 'POST', url: '/api/auth/signup', data: { requestedRole: 'LIBRARIAN', zone: 'Z' } })
    await getSignupZones()
    expect(last()).toMatchObject({ method: 'GET', url: '/api/auth/zones' })
    await getMe()
    expect(last()).toMatchObject({ method: 'GET', url: '/api/users/me' })
    await logout()
    expect(last()).toMatchObject({ method: 'POST', url: '/api/auth/logout' })
  })

  it('사서 권한 신청 목록과 승인·반려 경로와 본문', async () => {
    await getLibrarianRequests()
    expect(last()).toMatchObject({ method: 'GET', url: '/api/users/librarian-requests' })
    await reviewLibrarianRequest(11, 'APPROVE')
    expect(last()).toMatchObject({ method: 'PUT', url: '/api/users/11/librarian-request', data: { decision: 'APPROVE' } })
    await reviewLibrarianRequest(12, 'REJECT')
    expect(last()).toMatchObject({ method: 'PUT', url: '/api/users/12/librarian-request', data: { decision: 'REJECT' } })
  })
})

describe('기준 설정 API (http)', () => {
  it('조회·저장·미리보기 경로와 본문', async () => {
    const body = { disposalThreshold: 55, weights: [{ criterion: 'DEMAND' as const, weight: 1 }] }
    await getEvaluationSettings()
    expect(last()).toMatchObject({ method: 'GET', url: '/api/evaluation/settings' })
    await updateEvaluationSettings(body)
    expect(last()).toMatchObject({ method: 'PUT', url: '/api/evaluation/settings', data: body })
    await previewEvaluationSettings(body)
    expect(last()).toMatchObject({ method: 'POST', url: '/api/evaluation/settings/preview', data: body })
  })
})

describe('홈 API (http)', () => {
  it('장서점검 조회 경로와 쿼리, 응답에서 필요한 값만 읽는다', async () => {
    await getHomeRooms()
    expect(last()).toMatchObject({ method: 'GET', url: '/api/scan-sessions/rooms' })
    await getHomeSessions({ status: ['IN_PROGRESS', 'REVIEW'], page: 0, size: 100 })
    expect(last().query).toBe('?status=IN_PROGRESS&status=REVIEW&page=0&size=100')
    await getHomeAnalysis(5)
    expect(last().url).toBe('/api/scan-sessions/5/analysis')
    await expect(getHomeReviewSummary(5)).resolves.toEqual({ totalRequired: 3, reviewed: 1, remaining: 2 })
    expect(last().query).toBe('?size=1')
    await expect(getHomeMissingCount(5)).resolves.toBe(4)
    await expect(getHomeDisposalCount(5)).resolves.toBe(7)
    expect(last().url).toBe('/api/scan-sessions/5/disposal-candidates')
  })

  it('폐기 조치 목록은 조건을 쿼리로 보낸다', async () => {
    await getDisposalDecisions({ decision: 'DISPOSE', zone: '인문과학정보실', size: 5 })
    expect(last()).toMatchObject({ method: 'GET', url: '/api/disposal-decisions' })
    expect(new URLSearchParams(last().query).get('decision')).toBe('DISPOSE')
    expect(new URLSearchParams(last().query).get('zone')).toBe('인문과학정보실')
  })
})
