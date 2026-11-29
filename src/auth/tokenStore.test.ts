import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryStorage } from '@/test/memoryStorage'
import { clearTokens, getTokens, hasTokens, saveTokens } from './tokenStore'

const KEY = 'libsync:auth'

describe('토큰 저장', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage())
    vi.stubGlobal('sessionStorage', memoryStorage())
  })
  afterEach(() => {
    clearTokens()
    vi.unstubAllGlobals()
  })

  it('로그인 상태 유지를 켜면 localStorage, 끄면 sessionStorage에 둔다', () => {
    saveTokens({ accessToken: 'A', refreshToken: 'R' }, true)
    expect(localStorage.getItem(KEY)).not.toBeNull()
    expect(sessionStorage.getItem(KEY)).toBeNull()
    saveTokens({ accessToken: 'B', refreshToken: 'S' }, false)
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(getTokens()).toEqual({ accessToken: 'B', refreshToken: 'S' })
  })

  it('유지 여부를 생략하면(재발급) 지금 토큰이 있던 저장소를 그대로 쓴다', () => {
    saveTokens({ accessToken: 'A', refreshToken: 'R' }, true)
    saveTokens({ accessToken: 'B', refreshToken: 'S' })
    expect(localStorage.getItem(KEY)).toContain('B')
    saveTokens({ accessToken: 'C', refreshToken: 'T' }, false)
    saveTokens({ accessToken: 'D', refreshToken: 'U' })
    expect(sessionStorage.getItem(KEY)).toContain('D')
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('지우면 어느 저장소에도 남지 않고, 깨진 값은 없는 것으로 본다', () => {
    saveTokens({ accessToken: 'A', refreshToken: 'R' }, true)
    clearTokens()
    expect(hasTokens()).toBe(false)
    localStorage.setItem(KEY, '{broken')
    expect(getTokens()).toBeNull()
    localStorage.setItem(KEY, JSON.stringify({ accessToken: 1 }))
    expect(getTokens()).toBeNull()
  })
})

describe('저장소를 쓸 수 없는 환경', () => {
  it('메모리에 두어 현재 페이지에서는 로그인이 유지된다', () => {
    saveTokens({ accessToken: 'A', refreshToken: 'R' }, true)
    expect(getTokens()).toEqual({ accessToken: 'A', refreshToken: 'R' })
    clearTokens()
    expect(getTokens()).toBeNull()
  })
})

describe('한 저장소만 막힌 환경', () => {
  afterEach(() => {
    clearTokens()
    vi.unstubAllGlobals()
  })

  it('sessionStorage 접근이 막혀도 localStorage에 둔 토큰을 읽는다', () => {
    vi.stubGlobal('localStorage', memoryStorage())
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      get() {
        throw new DOMException('blocked', 'SecurityError')
      },
    })
    saveTokens({ accessToken: 'A', refreshToken: 'R' }, true)
    expect(localStorage.getItem(KEY)).not.toBeNull()
    expect(getTokens()).toEqual({ accessToken: 'A', refreshToken: 'R' })
    Reflect.deleteProperty(globalThis, 'sessionStorage')
  })
})
