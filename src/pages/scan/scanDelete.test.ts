import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement, type ComponentProps, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/ApiError'
import { clearTokens } from '@/auth/tokenStore'
import { readAuthSession, scanMeQueryOptions } from '@/hooks/scan/authSession'
import { scanKeys } from '@/hooks/scan/queryKeys'
import { scanSessionQueryOptions } from '@/hooks/scan/useScanSession'
import { resetScanStore } from '@/mocks/scan/store'
import SessionShelfDetailPage from '@/pages/shelf/SessionShelfDetailPage'
import SessionShelfMapPage from '@/pages/shelf/SessionShelfMapPage'
import ShelfDetailPage from '@/pages/shelf/ShelfDetailPage'
import { signIn, storeTokens } from '@/test/scanAuth'
import ScanDeleteDialog from './ScanDeleteDialog'
import ScanDetailPage from './ScanDetailPage'
import ScanListPage from './ScanListPage'
import {
  DELETE_TEXT,
  describeDeleteError,
  getRemovalView,
  removedNoticeText,
  removedState,
  type RemovalAttempt,
} from './scanDeleteView'
import { useRemovalRedirect } from './useRemovalRedirect'

// 회차 삭제 화면: 버튼 노출, 확인 모달, 시도 상태별 안내, 삭제된 회차의 화면. 실제 화면을 정적 마크업으로 렌더링한다.

vi.mock('./useRemovalRedirect', () => ({ useRemovalRedirect: vi.fn() }))

const attempt = (value: Partial<RemovalAttempt>): RemovalAttempt => ({
  status: 'idle', action: 'delete', outcome: undefined, error: null, ...value,
})
const view = (input: Partial<Parameters<typeof getRemovalView>[0]> = {}) =>
  getRemovalView({ status: 'REVIEW', permission: 'allowed', latest: undefined, finalizing: false, ...input })
const apiError = (status: number, code: string) => new ApiError(status, { code, message: '서버 원문', errors: [] })

describe('삭제 영역의 표시 규칙', () => {
  it.each(['IN_PROGRESS', 'REVIEW'] as const)('사서의 %s 회차에는 삭제 버튼이 있다', (status) => {
    expect(view({ status }).button).toStrictEqual({ label: '점검 회차 삭제', disabled: false })
  })

  it('확정한 회차에는 없다', () => {
    expect(view({ status: 'COMPLETED' }).button).toBeNull()
  })

  it.each(['denied', 'checking', 'failed'] as const)('권한이 %s면 없다', (permission) => {
    expect(view({ permission }).button).toBeNull()
  })

  it.each([
    ['delete', '삭제 중…'],
    ['check', '확인 중…'],
  ] as const)('%s 진행 중에는 비활성이다', (action, label) => {
    expect(view({ latest: attempt({ status: 'pending', action }) })).toMatchObject({
      button: { label, disabled: true }, pending: true, notice: null,
    })
  })

  it('확정 요청 중에는 비활성이다', () => {
    expect(view({ finalizing: true }).button?.disabled).toBe(true)
  })

  it.each(['deleted', 'gone'] as const)('없어진 회차(%s)에는 버튼이 없다', (outcome) => {
    expect(view({ latest: attempt({ status: 'success', outcome }) })).toMatchObject({ button: null, notice: null })
  })

  it('회차명을 모르면 알림 없이 목록으로 옮긴다', () => {
    expect(removedState({ outcome: 'deleted', sessionName: undefined })).toBeNull()
    expect(removedNoticeText(removedState({ outcome: 'gone', sessionName: '점검' }))).toContain('점검')
  })

  it('삭제 여부를 모르면 다시 삭제할 수 없고 다시 확인만 한다', () => {
    expect(view({ latest: attempt({ status: 'success', outcome: 'unverified' }) })).toMatchObject({
      button: { disabled: true }, notice: DELETE_TEXT.unverified, canRecheck: true,
    })
  })

  it('남아 있으면 앞선 요청의 실패를 단정하지 않고 다시 삭제할 수 있다', () => {
    const result = view({ latest: attempt({ status: 'success', outcome: 'remains' }) })
    expect(result).toMatchObject({ button: { disabled: false }, notice: DELETE_TEXT.remains, canRecheck: false })
    expect(result.notice).toContain('늦게 처리될 수 있')
    expect(result.notice).not.toContain('삭제하지 못했습니다')
  })

  it('확정된 회차가 되어 버튼이 없어져도 거절 안내는 남는다', () => {
    expect(view({ status: 'COMPLETED', latest: attempt({ status: 'error', error: apiError(409, 'SCAN_011') }) })).toMatchObject({
      button: null, notice: DELETE_TEXT.notDeletable,
    })
  })

  it.each([
    [apiError(403, 'COMMON_005'), DELETE_TEXT.forbidden],
    [apiError(409, 'SCAN_011'), DELETE_TEXT.notDeletable],
    [apiError(409, 'SCAN_012'), DELETE_TEXT.dependent],
    [apiError(400, 'COMMON_001'), DELETE_TEXT.generic],
  ])('실패 안내 %#: 서버 원문을 쓰지 않는다', (error, text) => {
    expect(describeDeleteError(error)).toBe(text)
  })

  it('목록 알림은 삭제 성공과 이미 없어진 회차를 구분한다', () => {
    expect(removedNoticeText({ removed: { outcome: 'deleted', sessionName: '점검' } })).toBe('‘점검’ 회차를 삭제했습니다.')
    expect(removedNoticeText({ removed: { outcome: 'gone', sessionName: '점검' } })).toBe('‘점검’ 회차는 더 이상 존재하지 않습니다.')
    for (const state of [null, undefined, {}, { fromList: true }, { removed: { outcome: 'x', sessionName: 'y' } }]) {
      expect(removedNoticeText(state)).toBeNull()
    }
  })
})

describe('확인 모달', () => {
  const dialog = (props: Partial<ComponentProps<typeof ScanDeleteDialog>> = {}) =>
    renderToStaticMarkup(
      createElement(ScanDeleteDialog, {
        sessionName: '2026년 점검', pending: false, canConfirm: true, onCancel: () => {}, onConfirm: () => {}, ...props,
      }),
    )
  const buttons = (html: string) =>
    [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(([tag, text]) => ({ text, disabled: tag.includes('disabled') }))

  it('제목, 대상 회차명, 복구할 수 없다는 설명과 취소·삭제 버튼', () => {
    const html = dialog()
    expect(html).toContain('점검 회차를 삭제하시겠습니까?')
    expect(html).toContain('2026년 점검')
    expect(html).toContain('이 회차의 점검 기록과 자동 분석 및 검토 결과가 함께 삭제됩니다. 삭제한 회차는 복구할 수 없습니다.')
    expect(buttons(html)).toStrictEqual([{ text: '취소', disabled: false }, { text: '삭제', disabled: false }])
  })

  it('삭제 중에는 두 버튼을 막고 처리 중임을 알린다', () => {
    expect(buttons(dialog({ pending: true, canConfirm: false }))).toStrictEqual([
      { text: '취소', disabled: true }, { text: '삭제 중…', disabled: true },
    ])
  })
})

describe('화면', () => {
  let client: QueryClient

  beforeEach(() => {
    resetScanStore({ now: () => Date.parse('2026-11-26T03:00:00Z') })
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, retryOnMount: false, refetchOnMount: false, staleTime: 60_000 } },
    })
  })

  afterEach(() => {
    client.clear()
    clearTokens()
    vi.unstubAllEnvs()
  })

  const render = (entry: string | { pathname: string; state: unknown }, route: string, page: ComponentType) =>
    renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(
          MemoryRouter,
          { initialEntries: [entry] },
          createElement(Routes, null, createElement(Route, { path: route, element: createElement(page) })),
        ),
      ),
    )
  const detail = (id: number) => render(`/scan/${id}`, '/scan/:sessionId', ScanDetailPage)
  const DELETE = '점검 회차 삭제'

  /** 상세를 Mock으로 채운 뒤 http 모드로 전환한다. */
  async function loadThenHttp(id: number) {
    await client.fetchQuery(scanSessionQueryOptions(id))
    vi.stubEnv('VITE_API_MODE', 'http')
  }

  it.each([
    ['IN_PROGRESS', 1, true],
    ['REVIEW', 3, true],
    ['COMPLETED', 5, false],
  ])('http 모드 사서, %s 회차', async (_status, id, shown) => {
    await loadThenHttp(id)
    signIn(client)
    expect(detail(id).includes(DELETE)).toBe(shown)
  })

  it.each([
    ['근로생', () => signIn(client, { role: 'STUDENT_WORKER' })],
    ['확인 전', () => storeTokens()],
    ['로그인 정보 없음', () => {}],
    ['계정이 바뀐 직후', () => { signIn(client); storeTokens({ sub: '2', sid: 'b' }) }],
  ])('%s: 삭제 버튼이 없다', async (_label, arrange) => {
    await loadThenHttp(1)
    arrange()
    expect(detail(1)).not.toContain(DELETE)
  })

  it('IN_PROGRESS 회차의 권한 확인 실패는 삭제 영역에서 안내한다', async () => {
    await loadThenHttp(1)
    storeTokens()
    await client
      .fetchQuery({ ...scanMeQueryOptions(readAuthSession()!.key), queryFn: () => Promise.reject(new Error('x')) })
      .catch(() => {})
    const html = detail(1)

    expect(html).not.toContain(DELETE)
    expect(html).toContain('권한을 확인하지 못해 사서 기능을 표시하지 않습니다.')
  })

  it('상세 화면은 회차를 읽는 중이어도 삭제 뒤의 목록 이동을 연결한다', async () => {
    expect(detail(3)).toContain('불러오는 중')
    expect(useRemovalRedirect).toHaveBeenLastCalledWith(3)

    await client.fetchQuery(scanSessionQueryOptions(5))
    detail(5)
    expect(useRemovalRedirect).toHaveBeenLastCalledWith(5)
  })

  it('mock 모드: 확정 전 회차에 삭제 버튼이 있다', async () => {
    await client.fetchQuery(scanSessionQueryOptions(1))
    expect(detail(1)).toContain(DELETE)
  })

  it('목록은 삭제 알림을 보이고, 알림이 없으면 보이지 않는다', () => {
    const state = { removed: { outcome: 'deleted', sessionName: '지운 회차' } }
    expect(render({ pathname: '/scan', state }, '/scan', ScanListPage)).toContain('‘지운 회차’ 회차를 삭제했습니다.')
    expect(render('/scan', '/scan', ScanListPage)).not.toContain('scan-removed')
  })

  it.each<[string, string, string, ComponentType]>([
    ['회차 상세', '/scan/3', '/scan/:sessionId', ScanDetailPage],
    ['회차 배치도', '/scan/3/shelf-map', '/scan/:sessionId/shelf-map', SessionShelfMapPage],
    ['회차 서가 상세', '/scan/3/shelf-map/1', '/scan/:sessionId/shelf-map/:shelfId', SessionShelfDetailPage],
    ['서가 상세(회차 지정)', '/shelf/1?session=3', '/shelf/:shelfId', ShelfDetailPage],
  ])('삭제된 회차의 %s: 받아 둔 값을 보이지 않고 목록으로 가는 길을 둔다', async (_label, path, route, page) => {
    await client.fetchQuery(scanSessionQueryOptions(3))
    const name = client.getQueryData<{ sessionName: string }>(scanKeys.session(3))!.sessionName
    await client
      .fetchQuery({
        ...scanSessionQueryOptions(3), staleTime: 0, retry: false,
        queryFn: () => Promise.reject(apiError(404, 'SCAN_001')),
      })
      .catch(() => {})

    const html = render(path, route, page)

    expect(html).toContain('장서점검 회차를 찾을 수 없습니다')
    expect(html).toContain('href="/scan"')
    expect(html).not.toContain(name)
  })
})
