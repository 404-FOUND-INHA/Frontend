import { matchPath } from 'react-router-dom'

export type NavKey = 'home' | 'scan' | 'shelf' | 'books'

export interface NavItem {
  key: NavKey
  label: string
  /** 이동할 경로. 없으면 아직 연결되지 않은 탭이며 비활성으로 표시한다. */
  to?: string
  /** true이면 정확히 일치할 때만 활성 (홈). 아니면 하위 경로에서도 활성 */
  end?: boolean
  /** 이 탭에서 들어가는 다른 경로. 하위 경로에서도 이 탭이 활성이다. */
  related?: readonly string[]
}

export const NAV_ITEMS: readonly NavItem[] = [
  { key: 'home', label: '홈', to: '/', end: true, related: ['/disposed'] }, // 폐기 확정 도서 목록은 홈에서 들어간다
  { key: 'scan', label: '점검', to: '/scan' }, // /scan, /scan/new, /scan/:sessionId 모두에서 활성
  { key: 'shelf', label: '서가', to: '/shelf' },
  { key: 'books', label: '도서 관리', to: '/books', related: ['/settings'] },
]

/** 현재 경로에서 활성이어야 하는 탭. 어느 탭에도 해당하지 않으면(예: 404) null */
export function getActiveNavKey(pathname: string): NavKey | null {
  const active = NAV_ITEMS.find(
    (item) =>
      (item.to !== undefined && matchPath({ path: item.to, end: item.end ?? false }, pathname)) ||
      item.related?.some((path) => matchPath({ path, end: false }, pathname)),
  )
  return active?.key ?? null
}
