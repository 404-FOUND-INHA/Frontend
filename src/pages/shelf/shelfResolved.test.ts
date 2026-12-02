import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { allScanReviewsQueryOptions } from '@/hooks/scan/useAllScanReviews'
import { completedSessionsQueryOptions } from '@/hooks/scan/useLatestCompletedSession'
import { scanAnalysisQueryOptions } from '@/hooks/scan/useScanAnalysis'
import { scanSessionQueryOptions } from '@/hooks/scan/useScanSession'
import { shelfObservationsQueryOptions } from '@/hooks/scan/useShelfObservations'
import { misplacementsQueryOptions } from '@/hooks/scan/useMisplacements'
import { shelvesQueryOptions } from '@/hooks/scan/useShelves'
import { findInvariantViolations, findJudgementViolations } from '@/mocks/scan/invariants'
import { createSeedData } from '@/mocks/scan/seed'
import { getScanStore, resetScanStore } from '@/mocks/scan/store'
import BookActions from './actions/BookActions'
import { useActionSheet } from './actions/useActionSheet'
import type { ShelfBook, ShelfDetailModel } from './detail/shelfDetailModel'
import { browseOrder } from './detail/shelfLayout'
import { useShelfDetail } from './detail/useShelfDetail'
import { buildShelfMapModel, type ShelfMapModel } from './shelfMapModel'
import { useShelfRoundData } from './useShelfRoundData'
import { resetDisposalDecisionStore } from '@/mocks/disposal/decisionStore'

// 이상 도서의 조치를 마친 뒤의 서가 표시(Mock). 배치도와 서가 상세가 같은 기준을 쓰는지 함께 확인한다.

let client: QueryClient

beforeEach(() => {
  resetDisposalDecisionStore([])
  resetScanStore({ now: () => Date.parse('2026-11-26T03:00:00Z') })
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false, refetchOnMount: false, staleTime: 60_000 } },
  })
})

afterEach(() => {
  client.clear()
})

const render = (element: ReactNode) => renderToStaticMarkup(createElement(QueryClientProvider, { client }, element))
const textOf = (html: string) => html.replaceAll('<!-- -->', '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

/** 지금의 저장 값으로 서가 상세와 배치도의 서가 모델을 만든다. */
async function view(sessionId: number, code: string) {
  const shelf = getScanStore().getShelves({ includeInactive: true }).find((s) => s.shelfCode === code)!
  client.clear()
  await client.fetchQuery(completedSessionsQueryOptions())
  await client.fetchQuery(shelvesQueryOptions({ zone: shelf.zone!, includeInactive: true }))
  const session = await client.fetchQuery(scanSessionQueryOptions(sessionId))
  await client.fetchQuery(scanAnalysisQueryOptions(sessionId))
  await client.fetchQuery(allScanReviewsQueryOptions(sessionId))
  await client.fetchQuery(shelfObservationsQueryOptions(sessionId, shelf.id))
  await client.fetchQuery(misplacementsQueryOptions(sessionId))
  const basis = { status: 'ready' as const, session }
  let detail!: ShelfDetailModel
  let map!: ShelfMapModel
  function Probe() {
    detail = useShelfDetail({ shelfId: shelf.id, zone: shelf.zone!, basis }).model
    const { shelves, ...round } = useShelfRoundData(shelf.zone!, basis, [])
    if (shelves.status === 'ready') map = buildShelfMapModel({ shelves, ...round, observations: new Map() })
    return null
  }
  render(createElement(Probe))
  if (detail.kind !== 'shelf' || map.kind !== 'map') throw new Error('서가 모델이 필요합니다')
  const onMap = map.entries.find((e) => e.shelfId === shelf.id)!
  // 배치도와 상세의 건수와 마커가 같다.
  expect([onMap.counts, onMap.markers]).toEqual([detail.entry.counts, detail.entry.markers])
  const books = detail.books!
  return {
    shelfId: shelf.id,
    counts: detail.entry.counts!,
    markers: detail.entry.markers,
    books,
    displayIds: browseOrder(detail.scene).filter((item) => item.kind === 'book').map((item) => item.id),
    book: (observationId: number) => books.find((b) => b.observationId === observationId)!,
  }
}

const relocate = (sessionId: number, observationId: number, memo: string | null = null) =>
  getScanStore().saveMisplacementDecision(sessionId, observationId, { decision: 'RELOCATED', memo })
const shown = (book: ShelfBook) => [book.status, book.appearance.fill, book.appearance.markers, book.resolution !== null]
const card = (book: ShelfBook, editable = true) =>
  render(
    createElement(BookActions, {
      book,
      observedShelfCode: 'B-01',
      location: null,
      access: { access: editable ? 'editable' : 'closed', busy: false, retry: () => {} },
      onReopenReview: () => {},
    }),
  )
function sheetActive(book: ShelfBook) {
  let active!: boolean
  function Probe() {
    active = useActionSheet(book, true).active
    return null
  }
  render(createElement(Probe))
  return active
}

describe('자동 판정 오배치의 이동 완료', () => {
  function seedShelfOrder(rows: { call: string; copy?: string; misplaced?: boolean; title?: string }[]) {
    const data = createSeedData()
    const shelf = data.shelves.find((s) => s.shelfCode === 'E-01')!
    const sessionId = 900
    data.sessions.push({ ...data.sessions.find((s) => s.id === 2)!, id: sessionId, zone: shelf.zone })
    data.sessionShelves.push({ sessionId, shelfId: shelf.id, scanStatus: 'RESULT_RECEIVED' })
    const ids = rows.map(({ call, copy, misplaced, title }, i) => {
      const id = 100_000 + i
      data.books.push({
        ...data.books[0], id, registrationNo: String(id), title: title ?? call, callNumber: call,
        copyNumber: copy ?? null, expectedShelfId: shelf.id, currentShelfId: shelf.id,
      })
      data.observations.push({
        ...data.observations[0], id, sessionId, shelfId: shelf.id, detectedOrder: i + 1, bookId: id,
        analysisStatus: misplaced ? 'MISPLACED' : 'NORMAL', statusReason: null,
      })
      return id
    })
    resetScanStore({ data })
    return { sessionId, ids, read: () => view(sessionId, shelf.shelfCode) }
  }

  it('E-01에서 세 번째로 촬영된 Applied C++를 정상 처리하면 23번째로 이동하고 다시 조회해도 유지된다', async () => {
    const rows = Array.from({ length: 22 }, (_, i) => ({ call: `005.133 문${40 + i}파` }))
    const { sessionId, ids, read } = seedShelfOrder([
      ...rows.slice(0, 2), { call: '055.133 문77어', title: 'Applied C++', misplaced: true }, ...rows.slice(2),
    ])
    const applied = ids[2]
    expect((await read()).displayIds).toEqual(ids)
    relocate(sessionId, applied)
    const expected = [...ids.filter((id) => id !== applied), applied]
    const after = await read()
    expect(after.displayIds).toEqual(expected)
    expect(after.books.map((b) => b.observationId)).toEqual(expected)
    expect(after.book(applied)).toMatchObject({ status: 'NORMAL', observation: { detectedOrder: 3 } })
    expect((await read()).displayIds).toEqual(expected)
  })

  it('여러 권을 하나씩 처리하면 처리한 복본만 옮기고 미조치 도서의 상대 순서를 지킨다', async () => {
    const call = '005.133 목66파'
    const { sessionId, ids, read } = seedShelfOrder([
      { call, copy: 'c.10', misplaced: true }, { call }, { call: '099 미조치', misplaced: true },
      { call, copy: 'c.3' }, { call: `${call} C.02`, misplaced: true },
    ])
    const [ten, first, pending, three, two] = ids
    relocate(sessionId, ten)
    expect((await read()).displayIds).toEqual([first, pending, three, ten, two])
    relocate(sessionId, two)
    const after = await read()
    expect(after.displayIds.filter((id) => id !== pending)).toEqual([first, two, three, ten])
    expect(after.displayIds.filter((id) => id !== two && id !== ten)).toEqual([first, pending, three])
    expect(after.book(pending).status).toBe('MISPLACED')
  })

  it('그 도서만 정상 색으로 바꾸고 미조치 건수에서 빼며, 카드에 조치 기록을 보여 준다', async () => {
    const before = await view(2, 'B-01')
    const [first, second] = before.books.filter((b) => b.status === 'MISPLACED')
    expect(before.counts).toMatchObject({ misplaced: 2 })
    expect(sheetActive(first)).toBe(true)

    relocate(2, first.observationId, '제자리에 꽂음')
    const after = await view(2, 'B-01')

    expect(shown(after.book(first.observationId))).toEqual(['NORMAL', 'plain', [], true])
    expect(shown(after.book(second.observationId))).toEqual(['MISPLACED', 'misplaced', ['misplaced'], false])
    expect(after.counts).toMatchObject({ misplaced: 1, normal: before.counts.normal + 1, total: before.counts.total })
    // 자동 분석 결과는 그대로다.
    expect(after.book(first.observationId).observation).toEqual(first.observation)
    expect(sheetActive(after.book(first.observationId))).toBe(false)
    const text = textOf(card(after.book(first.observationId)))
    expect(text).toMatch(
      /조치 기록 기존 상태 오배치 조치 결과 정상으로 처리하기 발견 서가 B-01 서가 정상 배치 서가 \S+ 서가 현재 등록 서가 .+ 조치자 김사서 조치 일시 [\d.]+ [\d:]+ 조치 메모 제자리에 꽂음/,
    )
    expect(text).not.toContain('검토 취소')

    relocate(2, second.observationId)
    const done = await view(2, 'B-01')
    expect(done.counts.misplaced).toBe(0)
    expect(done.markers).not.toContain('misplaced')
  })
})

describe('사서 검토를 거치는 조치', () => {
  const NORMAL_BOOK_SHELF = 'B-02'
  async function pending() {
    const before = await view(2, NORMAL_BOOK_SHELF)
    const book = before.books.find((b) => b.status === 'REVIEW_REQUIRED')!
    return { before, observationId: book.observationId }
  }
  /** 이 회차에서 아직 확정하지 않은 도서. here면 정상 배치 서가가 이 서가다. */
  function bookFor(shelfId: number, here: boolean) {
    const data = getScanStore().snapshot()
    const observations = data.observations.filter((o) => o.sessionId === 2)
    const ids = new Set(observations.map((o) => o.id))
    const used = new Set([
      ...observations.map((o) => o.bookId),
      ...data.reviews.filter((r) => ids.has(r.observationId)).map((r) => r.finalBookId),
    ])
    return data.books.find(
      (b) => !used.has(b.id) && b.lifecycleStatus === 'NORMAL' && b.expectedShelfId !== null && (b.expectedShelfId === shelfId) === here,
    )!.id
  }
  /** 최종 판정은 저장소가 정상 배치 서가로 정한다. */
  const identify = (observationId: number, finalBookId: number) =>
    getScanStore().saveReview(2, observationId, { action: 'IDENTIFY_BOOK', finalBookId, comment: '확인함' })

  it('정상으로 확정하면 조치 완료이고, 검토를 취소하면 다시 검토 필요다', async () => {
    const { before, observationId } = await pending()
    identify(observationId, bookFor(before.shelfId, true))
    const after = await view(2, NORMAL_BOOK_SHELF)

    expect(shown(after.book(observationId))).toEqual(['NORMAL', 'plain', [], true])
    expect(after.counts.reviewRequired).toBe(before.counts.reviewRequired - 1)
    const text = textOf(card(after.book(observationId)))
    expect(text).toMatch(/기존 상태 검토 필요 조치 결과 도서 식별 확정 \(정상\) 조치자 김사서 조치 일시 .* 조치 메모 확인함/)
    expect(text).toContain('검토 수정')
    expect(text).toContain('검토 취소')
    expect(textOf(card(after.book(observationId), false))).not.toContain('검토 취소')

    getScanStore().deleteReview(2, observationId)
    const cancelled = await view(2, NORMAL_BOOK_SHELF)
    expect(shown(cancelled.book(observationId))).toEqual(['REVIEW_REQUIRED', 'reviewRequired', ['reviewRequired'], false])
    expect(cancelled.counts).toEqual(before.counts)
  })

  it('오배치로 확정하면 식별만으로는 정상이 아니고, 이동 완료 뒤에 정상이다. 검토를 다시 만들면 이전 기록은 쓰지 않는다', async () => {
    const { before, observationId } = await pending()
    const bookId = bookFor(before.shelfId, false)
    identify(observationId, bookId)
    const identified = await view(2, NORMAL_BOOK_SHELF)
    expect(shown(identified.book(observationId))).toEqual(['MISPLACED', 'misplaced', ['misplaced'], false])
    expect(identified.counts.misplaced).toBe(before.counts.misplaced + 1)

    relocate(2, observationId)
    const moved = await view(2, NORMAL_BOOK_SHELF)
    expect(shown(moved.book(observationId))).toEqual(['NORMAL', 'plain', [], true])
    expect(moved.counts).toMatchObject({ misplaced: before.counts.misplaced, reviewRequired: 0 })
    expect(textOf(card(moved.book(observationId)))).toContain('기존 상태 검토 필요 (식별 결과 오배치)')

    getScanStore().deleteReview(2, observationId)
    const cancelled = await view(2, NORMAL_BOOK_SHELF)
    expect(cancelled.book(observationId).status).toBe('REVIEW_REQUIRED')
    expect(cancelled.counts).toEqual(before.counts)

    identify(observationId, bookId)
    // 같은 도서로 다시 확정해도 이전 이동 기록은 다시 저장하기 전까지 무효다.
    const again = await view(2, NORMAL_BOOK_SHELF)
    expect(again.book(observationId).status).toBe('MISPLACED')
    expect(again.counts.misplaced).toBe(before.counts.misplaced + 1)
    expect(again.book(observationId).invalidDecision).toMatchObject({ effective: false, invalidReason: 'REVIEW_CANCELED' })

    relocate(2, observationId)
    expect((await view(2, NORMAL_BOOK_SHELF)).book(observationId).status).toBe('NORMAL')
    identify(observationId, bookFor(before.shelfId, false))
    const changed = await view(2, NORMAL_BOOK_SHELF)
    expect(changed.book(observationId).invalidDecision?.invalidReason).toBe('REVIEW_CHANGED')
  })
})

describe('앱의 Mock 시드', () => {
  it('식별 불가·제외 기록이 없고 저장 데이터 규칙을 지킨다', () => {
    const data = createSeedData({ identifyAll: true })
    expect(data.reviews.filter((r) => r.action !== 'IDENTIFY_BOOK')).toEqual([])
    expect(findInvariantViolations(data)).toEqual([])
    expect(findJudgementViolations(data)).toEqual([])
  })
})
