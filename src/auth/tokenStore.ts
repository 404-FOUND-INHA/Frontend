import type { TokenResponse } from '@/types/auth'

// 로그인 토큰 보관. "로그인 상태 유지"를 켜면 localStorage(브라우저를 닫아도 유지), 끄면 sessionStorage(탭을 닫으면 삭제).
// 저장소를 쓸 수 없는 환경에서는 현재 페이지가 열려 있는 동안만 메모리에 둔다.

const KEY = 'libsync:auth'

export interface StoredTokens {
  accessToken: string
  refreshToken: string
}

let memory: StoredTokens | null = null

function storages(): Storage[] {
  // 한 저장소만 막힌 환경에서도 다른 저장소는 쓸 수 있게 각각 확인한다.
  const list: Storage[] = []
  for (const get of [() => localStorage, () => sessionStorage]) {
    try {
      list.push(get())
    } catch {
      // 이 저장소 접근이 막힌 환경
    }
  }
  return list
}

function parse(raw: string | null): StoredTokens | null {
  if (!raw) return null
  try {
    const value: unknown = JSON.parse(raw)
    if (
      typeof value === 'object' &&
      value !== null &&
      typeof (value as StoredTokens).accessToken === 'string' &&
      typeof (value as StoredTokens).refreshToken === 'string'
    ) {
      return value as StoredTokens
    }
  } catch {
    // 깨진 값은 없는 것으로 본다
  }
  return null
}

export function getTokens(): StoredTokens | null {
  if (memory) return memory
  for (const storage of storages()) {
    try {
      const tokens = parse(storage.getItem(KEY))
      if (tokens) return tokens
    } catch {
      // 다음 저장소를 본다
    }
  }
  return null
}

/** keep이 없으면 지금 토큰이 있던 저장소를 그대로 쓴다(토큰 재발급). */
export function saveTokens(tokens: Pick<TokenResponse, 'accessToken' | 'refreshToken'>, keep?: boolean): void {
  const value: StoredTokens = { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken }
  const persistent = keep ?? isPersistent()
  clearTokens()
  memory = value
  try {
    ;(persistent ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(value))
    memory = null
  } catch {
    // 저장소를 쓸 수 없으면 메모리 값만 유지한다
  }
}

export function clearTokens(): void {
  memory = null
  for (const storage of storages()) {
    try {
      storage.removeItem(KEY)
    } catch {
      // 무시
    }
  }
}

export function hasTokens(): boolean {
  return getTokens() !== null
}

function isPersistent(): boolean {
  try {
    return localStorage.getItem(KEY) !== null
  } catch {
    return false
  }
}
