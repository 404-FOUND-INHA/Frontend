import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '@/test/memoryStorage'
import { markOnboardingDone } from '@/utils/onboarding'
import { mainEntryRedirect } from './guard'
import { clearTokens, saveTokens } from './tokenStore'

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('sessionStorage', memoryStorage())
})
afterEach(() => {
  clearTokens()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('하단 탭 화면 진입', () => {
  it('처음 방문이면 스플래시가 먼저다', () => {
    vi.stubEnv('VITE_API_MODE', 'http')
    expect(mainEntryRedirect()).toBe('/splash')
  })

  it('http 모드에서 로그인하지 않았으면 로그인 화면, 로그인했으면 그대로 들어간다', () => {
    markOnboardingDone()
    vi.stubEnv('VITE_API_MODE', 'http')
    expect(mainEntryRedirect()).toBe('/login')
    saveTokens({ accessToken: 'A', refreshToken: 'R' }, false)
    expect(mainEntryRedirect()).toBeNull()
  })

  it('mock 모드는 로그인을 요구하지 않는다', () => {
    markOnboardingDone()
    vi.stubEnv('VITE_API_MODE', 'mock')
    expect(mainEntryRedirect()).toBeNull()
  })
})
