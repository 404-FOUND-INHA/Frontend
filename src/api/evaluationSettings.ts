import { apiMode } from '@/config/env'
import { buildPreview } from '@/mocks/evaluation/preview'
import { getEvaluationSettingsStore } from '@/mocks/evaluation/settingsStore'
import type { EvaluationPreviewRequest, EvaluationPreviewResponse } from '@/types/evaluation/preview'
import type { EvaluationSettingsResponse, EvaluationSettingsUpdateRequest } from '@/types/evaluation/settings'
import { request } from './client'
import { simulateLatency } from './scanSessions'

// 평가 설정 데이터 접근 계층. http 모드면 Backend를, mock 모드면 Mock 저장소를 쓴다.
// 반환 타입은 실제 API의 data와 같고, 실패하면 ApiError(Backend 오류 응답) 또는 원래 오류(네트워크)를 던진다.

const URL = '/api/evaluation/settings'

/** GET /api/evaluation/settings */
export async function getEvaluationSettings(): Promise<EvaluationSettingsResponse> {
  if (apiMode() === 'http') return request<EvaluationSettingsResponse>({ method: 'GET', url: URL })
  await simulateLatency()
  return getEvaluationSettingsStore().getActive()
}

/** PUT /api/evaluation/settings (사서 전용). 저장하면 새 버전이 활성화된다. */
export async function updateEvaluationSettings(body: EvaluationSettingsUpdateRequest): Promise<EvaluationSettingsResponse> {
  if (apiMode() === 'http') return request<EvaluationSettingsResponse>({ method: 'PUT', url: URL, data: body })
  await simulateLatency()
  return getEvaluationSettingsStore().update(body)
}

/** POST /api/evaluation/settings/preview. 저장하지 않은 기준의 예상 영향(아무것도 저장하지 않는다). */
export async function previewEvaluationSettings(body: EvaluationPreviewRequest): Promise<EvaluationPreviewResponse> {
  if (apiMode() === 'http') return request<EvaluationPreviewResponse>({ method: 'POST', url: `${URL}/preview`, data: body })
  await simulateLatency()
  return buildPreview(body, getEvaluationSettingsStore().getActive())
}
