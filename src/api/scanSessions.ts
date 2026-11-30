import type { AxiosRequestTransformer } from 'axios'
import { apiMode } from '@/config/env'
import { getScanStore } from '@/mocks/scan/store'
import type {
  PageResponse,
  ScanRoomResponse,
  ScanSessionCreateRequest,
  ScanSessionListParams,
  ScanSessionResponse,
} from '@/types/scan/api'
import type { FinalizeResponse } from '@/types/scan/review'
import { ApiError } from './ApiError'
import { apiClient, request } from './client'

// 장서점검 A1 데이터 접근 계층. http 모드면 Backend를, mock 모드면 Mock 저장소를 쓴다. UI와 훅은 이 파일만 바라본다.
// 함수 시그니처와 반환 타입은 실제 API의 data(응답 봉투를 벗긴 값)와 같고, 실패하면 상태 코드와 Backend 에러 코드를
// 가진 ApiError를 던진다. http 모드의 응답 없는 실패(네트워크 오류, 시간 초과)는 원래 오류이며 Mock으로 대체하지 않는다.

const MOCK_LATENCY_MS = 300

// 화면에서 로딩 상태가 보이도록 지연시키되, 테스트에서는 지연하지 않는다.
// 지연 후에 저장소를 읽고 바꾸므로 검사와 저장 사이에 await가 끼지 않는다. (store.ts 설명 참고)
export function simulateLatency(): Promise<void> {
  if (import.meta.env.MODE === 'test') return Promise.resolve()
  return new Promise((resolve) => setTimeout(resolve, MOCK_LATENCY_MS))
}

/** GET /api/scan-sessions/rooms */
export async function getScanRooms(): Promise<ScanRoomResponse[]> {
  if (apiMode() === 'http') return request<ScanRoomResponse[]>({ method: 'GET', url: '/api/scan-sessions/rooms' })
  await simulateLatency()
  return getScanStore().getRooms()
}

/** GET /api/scan-sessions */
export async function getScanSessions(params: ScanSessionListParams = {}): Promise<PageResponse<ScanSessionResponse>> {
  if (apiMode() === 'http') {
    return request<PageResponse<ScanSessionResponse>>({ method: 'GET', url: '/api/scan-sessions', params })
  }
  await simulateLatency()
  return getScanStore().getSessions(params)
}

/** GET /api/scan-sessions/{id} */
export async function getScanSession(id: number): Promise<ScanSessionResponse> {
  if (apiMode() === 'http') return request<ScanSessionResponse>({ method: 'GET', url: `/api/scan-sessions/${id}` })
  await simulateLatency()
  return getScanStore().getSession(id)
}

/** 요청을 보내기 직전의 확인. authorization은 그 요청에 실제로 붙은 헤더다. 던지면 보내지 않는다. */
export type SendCheck = (authorization: string | undefined) => void

/**
 * 첫 전송 직전에 확인하는 transformRequest. 요청 interceptor(인증 헤더)가 모두 끝난 뒤, 전송과 같은 실행 흐름에서
 * 불린다. 401 재발급 뒤의 재전송에는 확인하지 않는다(공통 클라이언트의 동작을 바꾸지 않는다).
 */
function checkedOnFirstSend(check: SendCheck): AxiosRequestTransformer[] {
  let checked = false
  const verify: AxiosRequestTransformer = (data, headers) => {
    if (!checked) {
      const authorization = headers.get('Authorization')
      check(typeof authorization === 'string' ? authorization : undefined)
      checked = true
    }
    return data
  }
  return [verify, ...[apiClient.defaults.transformRequest ?? []].flat()]
}

/** POST /api/scan-sessions (사서 전용). beforeSend는 http 모드에서만 쓴다. */
export async function createScanSession(
  body: ScanSessionCreateRequest,
  beforeSend?: SendCheck,
): Promise<ScanSessionResponse> {
  if (apiMode() === 'http') {
    return request<ScanSessionResponse>({
      method: 'POST',
      url: '/api/scan-sessions',
      data: body,
      ...(beforeSend && { transformRequest: checkedOnFirstSend(beforeSend) }),
    })
  }
  await simulateLatency()
  return getScanStore().createSession(body)
}

/**
 * DELETE /api/scan-sessions/{id} (사서 전용). 확정 전 회차를 점검 기록과 함께 물리 삭제한다.
 * 삭제할 수 있는지는 서버(mock 모드는 저장소)가 판단한다. 성공 응답에는 data가 없다.
 */
export async function deleteScanSession(id: number): Promise<void> {
  if (apiMode() === 'http') return request<void>({ method: 'DELETE', url: `/api/scan-sessions/${id}` })
  await simulateLatency()
  getScanStore().deleteSession(id)
}

/** 보류 중인 확정을 호출했을 때의 오류 코드. Backend 코드가 아니라 Frontend가 만든다. */
export const FINALIZE_ON_HOLD_CODE = 'CLIENT_FINALIZE_ON_HOLD'

/**
 * http 모드의 회차 확정은 보류한다(POLICY-001). 확정하면 Backend가 자동 매칭 결과를 도서의 현재 서가에 반영하는데,
 * 낮은 신뢰도나 동점인 OCR 매칭도 검토 없이 매칭 성공이 되어 잘못된 위치가 저장될 수 있다. 동점 매칭은 신뢰도가
 * 1이어서 응답만으로는 골라낼 수 없다. 정책이 정해지면 확정 요청(POST /api/scan-sessions/{id}/finalize)을 연결한다.
 */
export function isFinalizeOnHold(): boolean {
  return apiMode() === 'http'
}

/** POST /api/scan-sessions/{id}/finalize (사서 전용). http 모드에서는 요청을 보내지 않고 거부한다. */
export async function finalizeScanSession(id: number): Promise<FinalizeResponse> {
  if (isFinalizeOnHold()) {
    throw new ApiError(0, { code: FINALIZE_ON_HOLD_CODE, message: '회차 확정 연동은 보류 중입니다.', errors: [] })
  }
  await simulateLatency()
  return getScanStore().finalizeSession(id)
}
