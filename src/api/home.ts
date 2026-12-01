import { apiMode } from '@/config/env'
import type { ScanAnalysisResponse } from '@/types/scan/analysis'
import type { PageResponse, ScanRoomResponse, ScanSessionResponse, ScanSessionStatus } from '@/types/scan/api'
import type { EvaluationListResponse } from '@/types/scan/evaluation'
import type { MissingCandidateResponse } from '@/types/scan/missingCandidate'
import { request } from './client'
import { getScanAnalysis } from './scanAnalysis'
import { getDisposalCandidates, getMissingCandidates } from './scanResults'
import { getScanRooms, getScanSessions } from './scanSessions'

// 홈 화면이 쓰는 장서점검 조회. http 모드면 Backend를, mock 모드면 기존 장서점검 Mock 데이터 접근 계층을 그대로 쓴다.
// 장서점검 화면과 조회 범위가 달라 기존 접근 계층(scanSessions.ts 등)은 바꾸지 않고, 홈에서 필요한 조회만 여기 둔다.
// 응답 타입은 기존 장서점검 타입(Backend 계약)과 같다.

const isHttp = () => apiMode() === 'http'

/** GET /api/scan-sessions/rooms */
export function getHomeRooms(): Promise<ScanRoomResponse[]> {
  return isHttp() ? request({ method: 'GET', url: '/api/scan-sessions/rooms' }) : getScanRooms()
}

/** GET /api/scan-sessions (생성일 내림차순) */
export function getHomeSessions(params: {
  status: ScanSessionStatus[]
  page: number
  size: number
}): Promise<PageResponse<ScanSessionResponse>> {
  return isHttp() ? request({ method: 'GET', url: '/api/scan-sessions', params }) : getScanSessions(params)
}

/** GET /api/scan-sessions/{id}/analysis */
export function getHomeAnalysis(sessionId: number): Promise<ScanAnalysisResponse> {
  return isHttp() ? request({ method: 'GET', url: `/api/scan-sessions/${sessionId}/analysis` }) : getScanAnalysis(sessionId)
}

/** GET /api/scan-sessions/{id}/missing-candidates 의 전체 건수 */
export async function getHomeMissingCount(sessionId: number): Promise<number> {
  const res: PageResponse<MissingCandidateResponse> = isHttp()
    ? await request({ method: 'GET', url: `/api/scan-sessions/${sessionId}/missing-candidates`, params: { size: 1 } })
    : await getMissingCandidates(sessionId, { size: 1 })
  return res.totalElements
}

/** GET /api/scan-sessions/{id}/disposal-candidates 의 폐기 검토 후보 수(회차 전체 평가 현황) */
export async function getHomeDisposalCount(sessionId: number): Promise<number> {
  const res: EvaluationListResponse = isHttp()
    ? await request({ method: 'GET', url: `/api/scan-sessions/${sessionId}/disposal-candidates`, params: { size: 1 } })
    : await getDisposalCandidates(sessionId, { size: 1 })
  return res.summary.disposalReview
}
