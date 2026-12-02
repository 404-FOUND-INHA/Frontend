// Access Token이 가리키는 로그인(인증 세션). 장서점검의 변경 요청 보호(hooks/scan/authSession.ts)와 공통 API 클라이언트가
// 같은 기준을 쓰도록 한곳에 둔다. 서명은 확인하지 않는다(인증·인가는 Backend가 한다).

export interface AuthSession {
  /** 같은 로그인이면 토큰을 재발급해도 같고, 계정·로그인·역할이 바뀌면 달라진다. */
  key: string
  /** Access Token의 사용자 ID. 읽을 수 없는 토큰이면 null */
  userId: string | null
}

function readClaims(token: string): { sub?: unknown; sid?: unknown; role?: unknown } | null {
  try {
    const payload = token.split('.')[1]
    if (!payload) return null
    const value: unknown = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
    return typeof value === 'object' && value !== null ? value : null
  } catch {
    return null
  }
}

/** 토큰 원문을 조회 키에 남기지 않기 위한 짧은 지문(djb2). 구분용이며 보안 기능이 아니다. */
function fingerprint(text: string): string {
  let hash = 5381
  for (let i = 0; i < text.length; i += 1) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0
  return `token:${hash >>> 0}`
}

/** Access Token이 가리키는 인증 세션 */
export function authSessionOf(token: string): AuthSession {
  const claims = readClaims(token)
  if (!claims || typeof claims.sub !== 'string') return { key: fingerprint(token), userId: null }
  return { key: JSON.stringify([claims.sub, claims.sid ?? null, claims.role ?? null]), userId: claims.sub }
}
