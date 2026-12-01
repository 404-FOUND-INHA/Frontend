export const env = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? '',
  apiTimeout: Number(import.meta.env.VITE_API_TIMEOUT ?? 10000),
} as const

export type ApiMode = 'mock' | 'http'

/**
 * 데이터 출처. 'http'이면 실제 Backend를 호출하고(회차 확정은 보류한다: api/scanSessions.ts), 'mock'이면 Mock 데이터를 쓴다.
 * 값이 없거나 다르면 'mock'이다. 호출할 때마다 읽어 테스트에서 vi.stubEnv로 바꿀 수 있다.
 */
export function apiMode(): ApiMode {
  return import.meta.env.VITE_API_MODE === 'http' ? 'http' : 'mock'
}
