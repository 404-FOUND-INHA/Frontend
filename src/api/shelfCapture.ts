import { apiMode } from '@/config/env'
import { demoCapture } from '@/mocks/scan/monitorDemo'
import { apiClient } from './client'

export interface SpineRegion {
  observationId: number
  bbox: { left: number; top: number; right: number; bottom: number }
  polygon?: [number, number][] | null
}

export interface CaptureGeometry {
  width: number
  height: number
  spines: SpineRegion[]
}

export interface ShelfCapture extends CaptureGeometry {
  image: Blob
}

/** 사진은 비공개 리소스다. 원본 요청에도 로그인 및 토큰 재발급 처리를 적용한다. */
export async function getShelfCapture(sessionId: number, shelfId: number, signal: AbortSignal): Promise<ShelfCapture | null> {
  if (apiMode() === 'mock') {
    const demo = demoCapture(sessionId, shelfId)
    if (!demo) return null
    const response = await fetch(demo.src, { signal })
    return response.ok ? { ...demo.geometry, image: await response.blob() } : null
  }

  const url = '/api/scan-sessions/' + sessionId + '/shelves/' + shelfId + '/capture'
  const response = await apiClient.get<{ data: CaptureGeometry }>(url, { signal })
  if (response.status === 204) return null
  const geometry = response.data.data
  if (!geometry?.spines?.length || !(geometry.width > 0 && geometry.height > 0)) return null
  const { data: image } = await apiClient.get<Blob>(url + '/image', { signal, responseType: 'blob' })
  return { ...geometry, image }
}
