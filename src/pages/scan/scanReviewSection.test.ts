import { MutationObserver, QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { createElement, type ComponentProps, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { scanKeys } from '@/hooks/scan/queryKeys'
import { finalizeScanSessionMutationOptions } from '@/hooks/scan/useFinalizeScanSession'
import { scanAnalysisQueryOptions } from '@/hooks/scan/useScanAnalysis'
import { actionSummaryQueryOptions } from '@/hooks/scan/useActionSummary'
import { scanSessionQueryOptions } from '@/hooks/scan/useScanSession'
import { createSeedData } from '@/mocks/scan/seed'
import { getScanStore, resetScanStore } from '@/mocks/scan/store'
import { finalizableSeed, relocateAll } from '@/test/relocate'
import ScanDetailPage from './ScanDetailPage'
import ScanFinalizeDialog from './ScanFinalizeDialog'
import { signIn } from '@/test/scanAuth'
import { clearTokens } from '@/auth/tokenStore'

// 실제 상세 화면을 정적 마크업으로 렌더링해, 쿼리·mutation 상태에 따른 화면을 확인한다.
// 정적 렌더링은 요청을 보내지 않으므로 필요한 상태는 캐시에 먼저 만든다. 클릭 동작은 다루지 않는다.

let client: QueryClient

beforeEach(() => {
  resetScanStore({ now: () => Date.parse('2026-11-26T03:00:00Z'), data: finalizableSeed(createSeedData()) })
  // 회차 3은 모든 1차 조치를 마친 상태, 회차 2는 미처리가 남은 상태다.
  relocateAll(getScanStore(), 3)
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false, refetchOnMount: false, staleTime: 60_000 } },
  })
})

afterEach(() => {
  clearTokens()
  client.clear()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

const render = (element: ReactNode) => renderToStaticMarkup(createElement(QueryClientProvider, { client }, element))

const renderPage = (id: number) =>
  render(
    createElement(
      MemoryRouter,
      { initialEntries: [`/scan/${id}`] },
      createElement(
        Routes,
        null,
        createElement(Route, { path: '/scan/:sessionId', element: createElement(ScanDetailPage) }),
      ),
    ),
  )

const loadSession = (id: number) => client.fetchQuery(scanSessionQueryOptions(id))
const loadActions = (id: number) => client.fetchQuery(actionSummaryQueryOptions(id))
async function load(id: number) {
  await loadSession(id)
  await loadActions(id)
}

/** 태그를 지운 화면 문구 */
const textOf = (html: string) => html.replaceAll('<!-- -->', '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

/** 버튼 문구와 비활성 여부 */
const buttonsOf = (html: string) =>
  [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(([, attributes, inner]) => ({
    text: textOf(inner).trim(),
    disabled: attributes.includes(' disabled=""'),
  }))
const button = (html: string, text: string) => buttonsOf(html).find((b) => b.text.startsWith(text))

const confirmButton = (html: string) => button(html, '점검 회차 확정')

describe('회차 상태별 조치 현황 영역', () => {
  it('IN_PROGRESS: 조치 현황, 배치도·확정 버튼이 없고 조회하지 않는다', async () => {
    await loadSession(1)
    const read = vi.spyOn(getScanStore(), 'getActionSummary')
    const html = renderPage(1)

    expect(html).not.toContain('1차 조치 현황')
    expect(html).not.toContain('서가 배치도')
    expect(confirmButton(html)).toBeUndefined()
    expect(client.getQueryCache().findAll({ queryKey: ['scan', 'actionSummary'] })).toEqual([])
    expect(read).not.toHaveBeenCalled()
  })

  it('REVIEW 미처리 있음: 검토 필요와 오배치의 완료·전체 권수와 미처리를 보이고 확정할 수 없다', async () => {
    await load(2)
    const html = renderPage(2)
    const text = textOf(html)
    const { review, misplaced } = getScanStore().getActionSummary(2)

    expect(html.indexOf('1차 조치 현황')).toBeGreaterThan(html.indexOf('자동 분석 결과'))
    expect(text).toContain(`검토 필요 도서 식별 ${review.reviewed} / ${review.total}권`)
    expect(text).toContain(`오배치 도서 이동 ${misplaced.relocated} / ${misplaced.total}권`)
    expect(text).toContain(`미처리 ${review.remaining + misplaced.remaining}권`)
    expect(text).toContain('확정 불가')
    expect(confirmButton(html)?.disabled).toBe(true)
    expect(text).toContain(`검토 필요 1권, 오배치 ${misplaced.remaining}권의 조치를 마치면`)
  })

  it('REVIEW 조치 완료: 확정할 수 있다', async () => {
    await load(3)
    const html = renderPage(3)

    expect(textOf(html)).toContain('검토 필요 도서 식별 7 / 7권')
    expect(textOf(html)).toContain('오배치 도서 이동 7 / 7권')
    expect(textOf(html)).toContain('확정 가능')
    expect(confirmButton(html)).toStrictEqual({ text: '점검 회차 확정', disabled: false })
    expect(textOf(html)).toContain('모든 1차 조치가 완료되었습니다.')
    expect(html).not.toContain('<dialog')
  })

  it('REVIEW 조치 대상 0권: 분수와 막대 대신 대상 없음으로 보이고 확정할 수 있다', async () => {
    await load(4)
    const html = renderPage(4)
    const text = textOf(html)

    expect(text).toContain('검토 필요 도서 식별 대상 없음')
    expect(text).toContain('오배치 도서 이동 대상 없음')
    expect(html).not.toContain('role="progressbar"')
    expect(text).not.toContain('0 / 0')
    expect(confirmButton(html)?.disabled).toBe(false)
    expect(text).toContain('조치할 도서가 없어 바로 확정할 수 있습니다.')
  })

  it('http 모드: 서버의 조치 현황이 확정 가능이면 사서에게 확정 버튼을 연다', async () => {
    await load(3) // 캐시는 Mock으로 채우고, 화면만 http 모드로 렌더링한다
    vi.stubEnv('VITE_API_MODE', 'http')
    signIn(client) // http 모드의 확정 영역은 사서에게만 보인다
    const html = renderPage(3)

    expect(confirmButton(html)?.disabled).toBe(false)
    expect(textOf(html)).not.toContain('아직 지원하지 않습니다')
  })

  it('COMPLETED: 조치 현황은 남고 확정 버튼과 확정 가능 여부는 없다', async () => {
    await load(5)
    const html = renderPage(5)

    expect(textOf(html)).toContain('1차 조치 현황')
    expect(textOf(html)).not.toMatch(/확정 가능|확정 불가/)
    expect(confirmButton(html)).toBeUndefined()
  })

  it.each([2, 5])('회차 %i: 그 회차의 서가 배치도로 이동하는 링크가 있다', async (id) => {
    await load(id)
    const html = renderPage(id)

    expect(html).toMatch(new RegExp(`<a class="scan-layout-btn" href="/scan/${id}/shelf-map"[^>]*>서가 배치도 보러가기`))
    expect(button(html, '서가 배치도 보러가기')).toBeUndefined()
  })
})

describe('조치 현황 조회 상태와 확정 버튼', () => {
  const expectNoCounts = (html: string) => {
    expect(textOf(html)).not.toMatch(/\d+ \/ \d+권|미처리 \d+권/)
    expect(html).not.toContain('role="progressbar"')
    expect(textOf(html)).not.toContain('대상 없음')
    expect(confirmButton(html)?.disabled).toBe(true)
    expect(textOf(html)).toContain('조치 현황을 확인한 뒤 회차를 확정할 수 있습니다.')
  }
  const failActions = () =>
    vi.spyOn(getScanStore(), 'getActionSummary').mockImplementation(() => {
      throw new Error('network')
    })

  it('로딩: 0권으로 표시하지 않는다', async () => {
    await loadSession(4)
    const html = renderPage(4)

    expect(html).toContain('조치 현황을 불러오는 중…')
    expectNoCounts(html)
  })

  it('최초 조회 실패: 0권으로 표시하지 않고 다시 시도를 제공한다', async () => {
    await loadSession(4)
    failActions()
    await expect(loadActions(4)).rejects.toThrow('network')
    const html = renderPage(4)

    expect(html).toContain('조치 현황을 불러오지 못했습니다.')
    expect(button(html, '다시 시도')?.disabled).toBe(false)
    expectNoCounts(html)
  })

  it('재조회 실패: 기존 권수를 유지하고 다시 시도를 제공하며 확정할 수 없다', async () => {
    await load(3)
    failActions()
    await client.refetchQueries({ queryKey: scanKeys.actionSummary(3) })
    const html = renderPage(3)

    expect(html).toContain('조치 현황을 새로 불러오지 못했습니다.')
    expect(textOf(html)).toContain('7 / 7권')
    expect(button(html, '다시 시도')?.disabled).toBe(false)
    expect(confirmButton(html)?.disabled).toBe(true)
  })

  it('재조회 중: 확정할 수 없고, 끝나면 다시 확정할 수 있다', async () => {
    await load(3)
    const observer = new QueryObserver(client, { ...actionSummaryQueryOptions(3), staleTime: 60_000 })
    const unsubscribe = observer.subscribe(() => {})
    const refetching = observer.refetch()

    expect(confirmButton(renderPage(3))?.disabled).toBe(true)
    await refetching
    expect(confirmButton(renderPage(3))?.disabled).toBe(false)
    unsubscribe()
  })
})

describe('확정 진행과 결과', () => {
  const mutate = (id: number) =>
    new MutationObserver(client, finalizeScanSessionMutationOptions(client, id)).mutate({ formSession: null })

  it('다시 연 화면에서도 진행 중인 회차의 확정 버튼은 비활성이고, 다른 회차는 영향이 없다', async () => {
    await load(3)
    await load(4)
    const running = mutate(3) // 이 화면의 컴포넌트가 시작하지 않은 요청

    expect(button(renderPage(3), '확정 중…')?.disabled).toBe(true)
    expect(confirmButton(renderPage(3))).toBeUndefined()
    expect(confirmButton(renderPage(4))?.disabled).toBe(false)
    await running
  })

  it('성공하면 완료 상태와 확정 결과(이동 완료 반영 포함)를 보이고 확정 버튼이 사라진다', async () => {
    await load(3)
    await client.fetchQuery(scanAnalysisQueryOptions(3))

    const response = await mutate(3)
    const html = renderPage(3)
    const text = textOf(html)

    expect(text).toContain('확정일: 2026.11.26')
    expect(text).toContain('장서점검이 완료되었습니다')
    expect(text).toContain(
      `회차를 확정했습니다. 위치 반영 도서 ${response.summary.confirmedBooks}권 이동 완료 반영 7권 소재불명 후보 ${response.summary.missingCandidates}권`,
    )
    expect(confirmButton(html)).toBeUndefined()
    expect(button(html, '확정 중…')).toBeUndefined()
    expect(text).toContain('자동 분석 결과')
    expect(text).toContain('전체 관측 96 권')
    expect(text).toContain('7 / 7권')
    expect(html).toContain('href="/scan/3/shelf-map"')
  })

  it('성공 후 다른 조회의 재조회가 실패해도 확정 버튼은 다시 나타나지 않는다', async () => {
    await load(3)
    const observers = [scanSessionQueryOptions(3), actionSummaryQueryOptions(3)].map(
      (options) => new QueryObserver<unknown>(client, { ...(options as object), staleTime: 60_000 } as never),
    )
    const unsubscribers = observers.map((observer) => observer.subscribe(() => {}))
    for (const method of ['getSession', 'getActionSummary'] as const) {
      vi.spyOn(getScanStore(), method).mockImplementation(() => {
        throw new Error('network')
      })
    }

    await mutate(3)
    const html = renderPage(3)

    expect(textOf(html)).toContain('장서점검이 완료되었습니다')
    expect(html).toContain('조치 현황을 새로 불러오지 못했습니다.')
    expect(confirmButton(html)).toBeUndefined()
    for (const unsubscribe of unsubscribers) unsubscribe()
  })
})

describe('확정 확인 모달', () => {
  const props: ComponentProps<typeof ScanFinalizeDialog> = {
    sessionName: '2026년 2학기 정기 장서점검',
    summary: {
      sessionId: 3,
      status: 'REVIEW',
      review: { total: 7, reviewed: 7, remaining: 0 },
      misplaced: { total: 2, relocated: 2, remaining: 0 },
      finalizable: true,
    },
    guide: '모든 1차 조치가 완료되었습니다.',
    pending: false,
    canConfirm: true,
    errorText: null,
    onCancel: () => {},
    onConfirm: () => {},
  }
  const renderDialog = (overrides: Partial<typeof props> = {}) =>
    render(createElement(ScanFinalizeDialog, { ...props, ...overrides }))

  it('회차명, 조치 현황, 변경 불가 안내와 취소·확정 버튼을 보인다', () => {
    const html = renderDialog()
    const text = textOf(html)

    expect(html).toMatch(/<dialog class="scan-dialog" aria-labelledby="[^"]+"/)
    for (const expected of [
      '점검 회차 확정',
      '2026년 2학기 정기 장서점검',
      '검토 필요 도서 식별 7 / 7권 완료',
      '오배치 도서 이동 2 / 2권 완료',
      '미처리 도서 0권',
      '확정하면 이동을 마친 도서는 정상 배치 서가로 반영되며, 검토 결과와 조치를 변경할 수 없습니다.',
    ]) {
      expect(text).toContain(expected)
    }
    expect(buttonsOf(html)).toStrictEqual([
      { text: '취소', disabled: false },
      { text: '확정', disabled: false },
    ])
    expect(html).not.toContain('role="alert"')
  })

  it('조치 대상 0권은 대상 없음으로 표시한다', () => {
    const none = { total: 0, reviewed: 0, relocated: 0, remaining: 0 }
    const text = textOf(renderDialog({ summary: { ...props.summary!, review: none, misplaced: none } }))
    expect(text).toContain('검토 필요 도서 식별 대상 없음')
    expect(text).not.toContain('0 / 0')
  })

  it('처리 중에는 두 버튼을 모두 막고 이전 오류를 숨긴다', () => {
    const html = renderDialog({ pending: true, canConfirm: false, errorText: '실패' })
    expect(buttonsOf(html)).toStrictEqual([
      { text: '취소', disabled: true },
      { text: '확정 중…', disabled: true },
    ])
    expect(html).toContain('aria-busy="true"')
    expect(html).not.toContain('role="alert"')
  })

  it('실패하면 모달 안에 안내하고 다시 시도할 수 있다', () => {
    const html = renderDialog({ errorText: '회차를 확정하지 못했습니다.' })
    expect(html).toMatch(/role="alert">회차를 확정하지 못했습니다\./)
    expect(buttonsOf(html).map((b) => b.disabled)).toEqual([false, false])
  })

  it('확정할 수 없게 되면 확정만 막고, 조치 현황을 모르면 권수를 보이지 않는다', () => {
    const html = renderDialog({ summary: null, canConfirm: false })
    expect(buttonsOf(html).map((b) => b.disabled)).toEqual([false, true])
    expect(html).not.toContain('<dl')
  })
})
