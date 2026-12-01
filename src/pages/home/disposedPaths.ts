/** 폐기 확정 도서 목록. zone이 있으면 그 자료실(회차의 자료실)을 골라 둔 채로 연다. */
export function disposedListPath(zone?: string): string {
  return zone ? `/disposed?${new URLSearchParams({ zone })}` : '/disposed'
}

/** 주소로 바로 들어온 목록에서 자료실을 바꿀 때 넘기는 상태. 바꾼 뒤에도 뒤로 가기가 홈으로 가게 한다. */
export const DIRECT_ENTRY_STATE = { directEntry: true } as const

/**
 * 앱 안의 이전 화면 없이 주소로 바로 들어왔는가. 첫 진입은 location.key가 'default'이고,
 * 자료실을 바꾸면(replace) 키가 새로 생기므로 그때는 넘겨받은 상태로 판단한다.
 */
export function isDirectEntry(location: { key: string; state: unknown }): boolean {
  if (location.key === 'default') return true
  const state = location.state
  return typeof state === 'object' && state !== null && (state as { directEntry?: unknown }).directEntry === true
}
