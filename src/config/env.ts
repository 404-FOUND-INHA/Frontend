export const env = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? '',
  apiTimeout: Number(import.meta.env.VITE_API_TIMEOUT ?? 10000),
} as const

export type ApiMode = 'mock' | 'http'

/**
 * 데이터 출처. 'http'이면 연동을 마친 화면(로그인·회원가입·기준 설정·홈)이 실제 Backend를 호출하고,
 * 아직 연동하지 않은 화면은 계속 Mock을 쓴다. 값이 없거나 다르면 'mock'이다.
 * 호출할 때마다 읽어 테스트에서 vi.stubEnv로 바꿀 수 있다.
 */
export function apiMode(): ApiMode {
  return import.meta.env.VITE_API_MODE === 'http' ? 'http' : 'mock'
}
