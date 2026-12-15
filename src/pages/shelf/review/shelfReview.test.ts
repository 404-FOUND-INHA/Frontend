import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import { bookQueryOptions } from '@/hooks/book/useBooks'
import { allMissingCandidatesQueryOptions } from '@/hooks/scan/useAllMissingCandidates'
import { allScanReviewsQueryOptions } from '@/hooks/scan/useAllScanReviews'
import { misplacementsQueryOptions } from '@/hooks/scan/useMisplacements'
import { disposalCandidatesByShelfQueryOptions } from '@/hooks/scan/useDisposalCandidatesByShelf'
import { disposalCandidatesInfiniteQueryOptions } from '@/hooks/scan/useDisposalCandidates'
import { completedSessionsQueryOptions } from '@/hooks/scan/useLatestCompletedSession'
import { scanAnalysisQueryOptions } from '@/hooks/scan/useScanAnalysis'
import { scanSessionQueryOptions } from '@/hooks/scan/useScanSession'
import { shelfQueryOptions } from '@/hooks/scan/useShelf'
import { shelfObservationsQueryOptions } from '@/hooks/scan/useShelfObservations'
import { shelvesQueryOptions } from '@/hooks/scan/useShelves'
import { getScanStore, resetScanStore } from '@/mocks/scan/store'
import type { ReviewResult } from '@/types/scan/review'
import BookActions from '../actions/BookActions'
import { useExpectedShelf } from '../actions/useExpectedShelf'
import { BookInfoCard } from '../detail/ShelfSheets'
import type { ShelfBook, ShelfDetailModel } from '../detail/shelfDetailModel'
import { useShelfDetail } from '../detail/useShelfDetail'
import SessionShelfDetailPage from '../SessionShelfDetailPage'
import MisplacedSheet from '../actions/misplaced/MisplacedSheet'
import { MISPLACED_PENDING_TEXT, NO_EXPECTED_SHELF_TEXT } from '../actions/misplaced/misplacedText'
import ReviewSheet, { type ReviewTarget } from './ReviewSheet'
import {
  OUTCOME_UNKNOWN_TEXT,
  PENDING_LOCATION_TEXT,
  previewJudgement,
  reviewAccessOf,
  reviewDoneText,
  reviewErrorText,
  reviewFields,
  specialStates,
  stateKeyOf,
  type ReviewAccess,
  type ReviewAccessInput,
} from './reviewView'
import type { ReviewAccessState } from './useReviewAccess'
import { shelfStatusQueryOptions } from '@/hooks/disposal/useDisposalDecisions'
import { resetDisposalDecisionStore } from '@/mocks/disposal/decisionStore'

// 서가 상세의 사서 검토 화면(Mock). 정적 마크업으로 렌더링한다. 창의 단계 이동과 저장 흐름은 브라우저에서 확인한다.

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

const render = (element: ReactNode, path = '/', route = '*') =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        MemoryRouter,
        { initialEntries: [path] },
        createElement(Routes, null, createElement(Route, { path: route, element })),
      ),
    ),
  )
const textOf = (html: string) => html.replaceAll('<!-- -->', '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const buttonsOf = (html: string) => [...html.matchAll(/<button [^>]*>(.*?)<\/button>/g)].map((m) => textOf(m[1]).trim())

async function load(sessionId: number, code: string) {
  const shelf = getScanStore().getShelves({ includeInactive: true }).find((s) => s.shelfCode === code)!
  await client.fetchQuery(shelfQueryOptions(shelf.id))
  await client.fetchQuery(completedSessionsQueryOptions())
  await client.fetchQuery(shelvesQueryOptions({ zone: shelf.zone!, includeInactive: true }))
  const session = await client.fetchQuery(scanSessionQueryOptions(sessionId))
  await client.fetchQuery(scanAnalysisQueryOptions(sessionId))
  await client.fetchQuery(allScanReviewsQueryOptions(sessionId))
  await client.fetchQuery(misplacementsQueryOptions(sessionId))
  await client.fetchQuery(shelfObservationsQueryOptions(sessionId, shelf.id))
  if (session.status === 'COMPLETED') {
    await client.fetchQuery(allMissingCandidatesQueryOptions(sessionId))
    await client.fetchQuery(disposalCandidatesByShelfQueryOptions(sessionId))
    await client.fetchQuery(shelfStatusQueryOptions(sessionId))
    await client.fetchInfiniteQuery(disposalCandidatesInfiniteQueryOptions(sessionId))
  }
  return { shelf, session }
}

const page = (sessionId: number, shelfId: number) =>
  render(
    createElement(SessionShelfDetailPage),
    `/scan/${sessionId}/shelf-map/${shelfId}`,
    '/scan/:sessionId/shelf-map/:shelfId',
  )

async function booksOf(sessionId: number, code: string) {
  const { shelf, session } = await load(sessionId, code)
  let model!: ShelfDetailModel
  function Probe() {
    model = useShelfDetail({ shelfId: shelf.id, zone: shelf.zone!, basis: { status: 'ready', session } }).model
    return null
  }
  render(createElement(Probe))
  if (model.kind !== 'shelf') throw new Error('서가 모델이 필요합니다')
  return model
}

const state = (access: ReviewAccess): ReviewAccessState => ({ access, busy: false, retry: () => {} })
const actions = (book: ShelfBook) =>
  render(
    createElement(BookActions, {
      book,
      observedShelfCode: 'A-01',
      location: null,
      access: state('closed'),
      onReopenReview: () => {},
    }),
  )

describe('검토할 수 있는 상태', () => {
  const base: ReviewAccessInput = {
    sessionStatus: 'REVIEW',
    sessionFailed: false,
    permission: 'allowed',
    reviewsReady: true,
    reviewsFetching: false,
  }

  it.each<[Partial<ReviewAccessInput>, ReviewAccess]>([
    [{}, 'editable'],
    [{ sessionStatus: 'COMPLETED', permission: 'denied' }, 'closed'],
    [{ sessionStatus: 'IN_PROGRESS' }, 'closed'],
    [{ sessionStatus: null }, 'closed'],
    [{ permission: 'denied' }, 'denied'],
    [{ permission: 'checking' }, 'checking'],
    [{ permission: 'failed' }, 'permissionFailed'],
    [{ reviewsFetching: true }, 'refreshing'],
    [{ reviewsReady: false }, 'stale'],
    [{ sessionFailed: true }, 'stale'],
  ])('%o → %s', (input, expected) => {
    expect(reviewAccessOf({ ...base, ...input })).toBe(expected)
  })
})

describe('검토 문구', () => {
  it('특수 상태만 알리고, 받지 못한 검토자와 없는 메모는 만들지 않는다', () => {
    expect(specialStates({ lifecycleStatus: 'NORMAL', loanStatus: 'AVAILABLE' })).toEqual([])
    expect(specialStates({ lifecycleStatus: 'DISPOSED', loanStatus: 'ON_LOAN' })).toEqual(['제적', '대출 중'])
    expect(specialStates({ lifecycleStatus: 'NORMAL', loanStatus: 'RESERVED' })).toEqual(['예약'])
    const review = {
      reviewId: 1,
      action: 'EXCLUDE',
      finalStatus: 'EXCLUDED',
      finalBook: null,
      comment: null,
      reviewerId: 1,
      reviewerName: null,
      reviewedAt: '2026-11-26T12:34:56',
    } satisfies ReviewResult
    expect(reviewFields(review).map((f) => `${f.label}:${f.value}`)).toEqual([
      '처리:점검에서 제외',
      '검토자:확인 불가',
      '검토 일시:2026.11.26 12:34',
      '메모:없음',
    ])
    expect(reviewDoneText(undefined)).toContain('검토를 취소')
  })

  it('특수 상태의 확인은 도서나 상태가 달라지면 다른 대상이다', () => {
    const key = stateKeyOf(1, ['대출 중'])
    expect(stateKeyOf(1, ['대출 중'])).toBe(key)
    for (const other of [stateKeyOf(1, ['분실']), stateKeyOf(1, ['제적', '대출 중']), stateKeyOf(1, []), stateKeyOf(2, ['대출 중'])]) {
      expect(other).not.toBe(key)
    }
  })

  it('거절은 까닭을 알리고, 결과를 모르는 실패는 실패라고 하지 않는다', () => {
    const error = (status: number, code: string) => new ApiError(status, { code, message: 'x', errors: [] })
    expect(reviewErrorText(error(409, ERROR_CODE.REVIEW_BOOK_ALREADY_ASSIGNED))).toContain('다른 관측에 이미 확정')
    expect(reviewErrorText(error(409, ERROR_CODE.REVIEW_SESSION_NOT_OPEN))).toContain('검토 중인 회차가 아니')
    expect(reviewErrorText(error(403, 'COMMON_005'))).toContain('권한')
    expect(reviewErrorText(error(503, 'COMMON_999'))).toBe(OUTCOME_UNKNOWN_TEXT)
    expect(reviewErrorText(new Error('Network Error'))).toBe(OUTCOME_UNKNOWN_TEXT)
  })
})

describe('완료 회차 카드의 검토 기록', () => {
  it('저장한 검토를 읽기 전용으로 보여 주고, 결과를 모르면 확인하지 못했다고 한다', async () => {
    const reviewed = (await booksOf(3, 'C-03')).books!.find((b) => b.review)!
    const html = actions(reviewed)
    expect(textOf(html)).toContain(`조치자 ${reviewed.review!.reviewerName}`)
    expect(buttonsOf(html)).toEqual([])
    const unknown = { ...reviewed, status: 'UNCONFIRMED' as const, resolution: null, review: null }
    expect(textOf(actions(unknown))).toContain('확인하지 못했습니다')
  })
})

describe('서가 화면', () => {
  it.each([
    [2, 'B-03', true],
    [5, 'A-02', false],
  ])('회차 %i의 %s에는 식별 불가·제외 목록이 없고, 위치 미반영 안내는 검토 중(%s)에만 있다', async (sessionId, code, reviewing) => {
    const { shelf } = await load(sessionId, code)
    const html = page(sessionId, shelf.id)
    expect(textOf(html)).not.toContain('식별 불가')
    expect(textOf(html)).not.toContain('검토자')
    expect(textOf(html).includes(PENDING_LOCATION_TEXT)).toBe(reviewing)
    expect(buttonsOf(html)).not.toContain('수정')
    expect(buttonsOf(html)).not.toContain('검토 취소')
  })
})

describe('오배치 위치', () => {
  function locate(book: ShelfBook) {
    let result!: ReturnType<typeof useExpectedShelf>
    function Probe() {
      result = useExpectedShelf(book)
      return null
    }
    render(createElement(Probe))
    return result
  }

  it('자동 매칭 정보가 없는 확정 도서는 도서 상세의 정상 배치 서가를 쓴다', async () => {
    const model = await booksOf(5, 'A-01')
    const auto = model.books!.find((b) => b.status === 'MISPLACED')!
    expect(locate(auto).location).toEqual({ state: 'known', shelfCode: auto.bookDetail!.expectedShelfCode })

    const manual = { ...auto, bookDetail: null }
    expect(locate(manual).location).toEqual({ state: 'loading' })
    await client.fetchQuery(bookQueryOptions(manual.book!.bookId))
    const found = locate(manual)
    expect(found.location).toEqual({ state: 'known', shelfCode: auto.bookDetail!.expectedShelfCode })

    const card = render(
      createElement(BookInfoCard, {
        book: found.book!,
        context: { finalized: true, status: { disposal: 'ready', evaluation: 'complete' } },
        onPrevious: null,
        onNext: null,
        onClose: () => {},
      }),
    )
    expect(textOf(card)).toContain(`정상 배치 ${auto.bookDetail!.expectedShelfCode} 서가`)
  })

  it('정상 배치 서가가 없으면 미지정, 조회에 실패하면 실패이고, 오배치가 아니면 안내하지 않는다', async () => {
    const model = await booksOf(5, 'A-01')
    const auto = model.books!.find((b) => b.status === 'MISPLACED')!
    expect(locate({ ...auto, bookDetail: { ...auto.bookDetail!, expectedShelfCode: null } }).location).toEqual({
      state: 'unset',
    })
    const unknown = { ...auto, bookDetail: null, book: { ...auto.book!, bookId: 999_999 } }
    await client.fetchQuery(bookQueryOptions(999_999)).catch(() => {})
    expect(locate(unknown).location).toMatchObject({ state: 'failed' })
    expect(locate(model.books!.find((b) => b.status === 'NORMAL')!).location).toBeNull()
  })
})

describe('검토 조치 시트', () => {
  const noop = () => {}
  async function sheet(
    target: Partial<ReviewTarget>,
    { current, access = 'editable' }: { current?: ReviewResult | null; access?: ReviewAccess } = {},
  ) {
    const model = await booksOf(3, 'C-03')
    const reviewed = model.books!.find((b) => b.review)!
    const full: ReviewTarget = {
      observation: reviewed.observation,
      baseReview: { ...reviewed.review!, comment: '이전 메모' },
      formSession: null,
      ...target,
    }
    const show = () =>
      render(
        createElement(ReviewSheet, {
          sessionId: 3,
          shelfId: model.entry.shelfId,
          shelfCode: 'C-03',
          target: full,
          currentReview: current === undefined ? full.baseReview : current,
          status: { text: '검토 필요', tone: 'review' as const },
          access: state(access),
          onClose: noop,
          onReload: noop,
          onDone: noop,
          onPendingChange: noop,
          onPrevious: null,
          onNext: null,
        }),
      )
    return { show, target: full }
  }
  const saveDisabled = (html: string) => /<button[^>]*action-save"[^>]*disabled=""[^>]*>도서 식별 확정/.test(html)

  it('미검토 도서는 인식 정보·검색·메모·식별 확정 순서이고, 도서를 고르기 전에는 확정할 수 없다', async () => {
    const { show } = await sheet({ baseReview: null }, { current: null })
    const html = show()
    const text = textOf(html)
    expect(text).toContain('도서 확인 및 조치 검토 필요 Vision 인식 정보')
    expect(text).not.toMatch(/검토 전|조치 전/)
    expect(text).toMatch(
      /Vision 인식 정보 .*발견 서가 C-03 서가 · 관측 순서 \d+번째.*도서 수동 식별.*도서를 검색하면 결과가 표시됩니다\..*조치 메모 \(선택\).*도서 식별 확정/,
    )
    expect(html).not.toContain('type="radio"')
    for (const removed of ['조치 결과', '식별 불가', '점검 대상에서 제외', '조치 보류']) expect(text).not.toContain(removed)
    expect(text).not.toMatch(/\d+단/)
    expect(text).toContain(PENDING_LOCATION_TEXT)
    expect(saveDisabled(html)).toBe(true)
    expect(buttonsOf(html)).not.toContain('검토 취소')
  })

  it('라벨 필드가 비어도 책등 원문과 검토 사유를 함께 보여 준다', async () => {
    const { target } = await sheet({})
    const observation = {
      ...target.observation, detectedTitle: null, detectedLabelRaw: null, matchedBook: null,
      ocrText: '  앙코르! PC 음악 신현종  ', statusReason: 'AMBIGUOUS_MATCH' as const,
    }
    const { show } = await sheet({ baseReview: null, observation })
    const text = textOf(show())
    expect(text).toContain('책등 원문 앙코르! PC 음악 신현종')
    expect(text).toContain('일치하는 도서 여러 권')
    expect(text).not.toContain('인식 정보 없음')
  })

  it('수정은 저장한 도서와 메모를 채우고, 바꾸기 전에는 확정할 수 없으며 취소할 수 있다', async () => {
    const { show, target } = await sheet({})
    await client.fetchQuery(bookQueryOptions(target.baseReview!.finalBook!.bookId))
    const html = show()
    expect(html).toMatch(/<textarea[^>]*maxLength="1000"[^>]*>이전 메모<\/textarea>/)
    expect(textOf(html)).toContain(`선택한 도서 다른 도서 선택 ${target.baseReview!.finalBook!.title}`)
    expect(html).not.toContain('action-badge--progress')
    expect(textOf(html)).not.toContain('도서를 검색하면')
    expect(saveDisabled(html)).toBe(true)
    expect(buttonsOf(html)).toContain('검토 취소')
  })

  it('이전에 식별 불가로 남긴 기록은 보여 주고, 도서를 골라 확정하거나 취소할 수 있다', async () => {
    const { show } = await sheet({
      baseReview: {
        reviewId: 9, action: 'MARK_UNIDENTIFIED', finalStatus: 'UNIDENTIFIED', finalBook: null, comment: '예전 메모',
        reviewerId: 1, reviewerName: '사서', reviewedAt: '2026-11-26T12:00:00',
      },
    })
    const html = show()
    expect(textOf(html)).toContain('처리 식별 불가')
    expect(textOf(html)).toContain('도서 수동 식별')
    expect(html).toMatch(/<textarea[^>]*>예전 메모<\/textarea>/)
    expect(saveDisabled(html)).toBe(true)
    expect(buttonsOf(html)).toContain('검토 취소')
  })

  it('특수 상태 도서는 확인하기 전에는 저장할 수 없다', async () => {
    const special = getScanStore().searchBooks('대출 중인', 0, 20).content[0]
    await client.fetchQuery(bookQueryOptions(special.id))
    const review = (await booksOf(3, 'C-03')).books!.find((b) => b.review)!.review!
    const { show } = await sheet({
      baseReview: { ...review, finalBook: { ...review.finalBook!, bookId: special.id } },
    })
    const html = show()
    expect(textOf(html)).toContain('특수 상태 도서입니다: 대출 중')
    expect(html).toContain('type="checkbox"')
    expect(saveDisabled(html)).toBe(true)
  })

  /** 고른 도서의 정상 배치 서가가 발견 서가와 같은지에 따른 저장 전 화면 */
  async function preview(here: boolean) {
    const review = (await booksOf(3, 'C-03')).books!.find((b) => b.review)!.review!
    const shelfId = getScanStore().getShelves({ includeInactive: true }).find((s) => s.shelfCode === 'C-03')!.id
    const data = getScanStore().snapshot()
    const book = data.books.find(
      (b) => b.expectedShelfId !== null && (b.expectedShelfId === shelfId) === here && b.lifecycleStatus === 'NORMAL' && b.loanStatus === 'AVAILABLE',
    )!
    await client.fetchQuery(bookQueryOptions(book.id))
    const { show } = await sheet({
      baseReview: { ...review, finalBook: { ...review.finalBook!, bookId: book.id } },
    })
    return show()
  }

  it('정상 배치 서가가 다르면 오배치를 예상해 알리고, 식별을 저장하기 전에는 이동 조치를 묻지 않는다', async () => {
    const html = await preview(false)
    expect(html).toContain('action-badge--misplaced')
    expect(textOf(html)).toMatch(/발견 서가 C-03 서가 정상 배치 서가 \S+ 서가 .*예상 판정: 오배치.*조치 메모.*도서 식별 확정/)
    expect(html).not.toContain('type="radio"')
    expect(buttonsOf(html)).toContain('도서 식별 확정')
    for (const removed of ['식별만 저장', '조치 완료']) expect(buttonsOf(html)).not.toContain(removed)
  })

  it('정상 배치 서가가 같으면 정상 예상이고 이동 완료를 묻지 않는다', async () => {
    const html = await preview(true)
    expect(html).toContain('action-badge--normal')
    expect(textOf(html)).toContain('예상 판정: 정상')
    expect(html).not.toContain('type="radio"')
    expect(buttonsOf(html)).toContain('도서 식별 확정')
  })

  it('정상 배치 서가를 모르면 판정하지 않는다', () => {
    expect(previewJudgement({ expectedShelf: null }, 1)).toBeNull()
    expect(previewJudgement({ expectedShelf: { id: 1 } }, 1)).toBe('NORMAL')
    expect(previewJudgement({ expectedShelf: { id: 2 } }, 1)).toBe('MISPLACED')
  })

  it.each<[ReviewAccess, string]>([
    ['denied', '검토는 사서만 할 수 있습니다.'],
    ['checking', '권한을 확인하는 중입니다.'],
    ['permissionFailed', '권한을 확인하지 못해'],
    ['closed', '검토 중인 회차가 아니어서'],
  ])('%s이면 입력 없이 기록과 까닭만 보인다', async (access, text) => {
    const { show } = await sheet({}, { access })
    const html = show()
    expect(textOf(html)).toContain(text)
    expect(textOf(html)).toContain('이전 메모')
    expect(html).not.toContain('<textarea')
    expect(buttonsOf(html)).not.toContain('도서 식별 확정')
  })

  it('갱신 중에는 입력을 보이되 저장할 수 없다', async () => {
    const { show } = await sheet({ baseReview: null }, { current: null, access: 'refreshing' })
    expect(textOf(show())).toContain('검토 상태를 확인하는 중입니다.')
    expect(saveDisabled(show())).toBe(true)
  })

  it('그사이 검토 결과가 바뀌었으면 취소하지 않게 하고 최신 결과를 불러오게 한다', async () => {
    const { show } = await sheet({ confirmCancel: true }, { current: null })
    const html = show()
    expect(textOf(html)).toContain('그사이 검토 결과가 바뀌었습니다')
    expect(buttonsOf(html)).toContain('최신 결과 다시 불러오기')
    expect(html).toMatch(/disabled="">검토 취소 확인<\/button>/)
  })
})

describe('오배치 조치 시트', () => {
  const noop = () => {}
  async function misplaced(
    change: (book: ShelfBook) => ShelfBook = (b) => b,
    location: Parameters<typeof MisplacedSheet>[0]['location'] = { state: 'known', shelfCode: 'B-02' },
    access = state('editable'),
  ) {
    const model = await booksOf(2, 'B-01')
    const book = change(model.books!.find((b) => b.status === 'MISPLACED')!)
    const show = (patch: Partial<Parameters<typeof MisplacedSheet>[0]> = {}) =>
      render(
        createElement(MisplacedSheet, {
          sessionId: 2,
          shelfId: model.entry.shelfId,
          shelfCode: 'B-01',
          book,
          location,
          formSession: null,
          baseReview: book.review,
          access,
          onClose: noop,
          onReload: noop,
          onEditReview: noop,
          onCancelReview: noop,
          onPendingChange: noop,
          onPrevious: null,
          onNext: null,
          ...patch,
        }),
      )
    return { book, show }
  }
  const saveDisabled = (html: string) => /<button[^>]*action-save"[^>]*disabled=""[^>]*>조치 완료/.test(html)
  const radios = (html: string) => [...html.matchAll(/<input type="radio"[^>]*>/g)].map((m) => m[0])

  it('배치 정보 아래의 조치 결과는 이동 완료 하나이고, 고르기 전에는 완료할 수 없다', async () => {
    const { book, show } = await misplaced()
    const html = show()
    const text = textOf(html)
    expect(text).toContain(`도서 확인 및 조치 오배치 ${book.book!.title}`)
    expect(text).toContain(`${book.book!.title} ${book.book!.callNumber} 등록번호: ${book.book!.registrationNo}`)
    expect(text).toContain('발견 서가 B-01 서가')
    expect(text).toContain('정상 배치 서가 B-02 서가')
    expect(text).toMatch(
      /배치 정보 .*조치 결과 정상으로 처리하기 도서를 정상 배치 서가로 이동했습니다\. 조치 메모 \(선택\).*조치 완료/,
    )
    expect(radios(html)).toHaveLength(1)
    expect(radios(html)[0]).not.toContain('checked')
    for (const removed of ['오탐', '조치 보류', 'Mock']) expect(text).not.toContain(removed)
    expect(html).toContain('maxLength="500"')
    expect(text).toContain(MISPLACED_PENDING_TEXT)
    expect(text).not.toContain(NO_EXPECTED_SHELF_TEXT)
    expect(saveDisabled(html)).toBe(true)
    // 화면을 보기만 해서는 기록이 생기지 않는다.
    expect(getScanStore().getMisplacementDecisions(2)).toEqual([])
  })

  it.each<[string, Parameters<typeof MisplacedSheet>[0]['location'], boolean]>([
    ['미지정', { state: 'unset' }, true],
    ['확인 실패', { state: 'failed', busy: false, retry: () => {} }, true],
    ['확인 중', { state: 'loading' }, false],
  ])('정상 배치 서가가 %s이면 완료할 수 없다', async (_label, location, explains) => {
    const { show } = await misplaced(undefined, location)
    expect(textOf(show()).includes(NO_EXPECTED_SHELF_TEXT)).toBe(explains)
    expect(saveDisabled(show())).toBe(true)
  })

  it('저장할 수 없는 사용자에게는 까닭을 알리고 입력을 막는다', async () => {
    const { show } = await misplaced(undefined, undefined, state('denied'))
    const html = show()
    expect(radios(html)).toHaveLength(1)
    expect(html).toMatch(/<fieldset class="action-choices" disabled="">/)
    expect(saveDisabled(html)).toBe(true)
  })

  it('이전 조치가 무효이면 이유를 알리고 다시 조치하게 한다', async () => {
    const decision = getScanStore().saveMisplacementDecision(
      2,
      (await misplaced()).book.observationId,
      { decision: 'RELOCATED', memo: '옮김' },
    )
    const { show } = await misplaced((book) => ({
      ...book,
      invalidDecision: { ...decision, effective: false, invalidReason: 'REVIEW_CHANGED' },
    }))
    expect(textOf(show())).toMatch(/이전 조치\(정상으로 처리하기 · 김사서 · .*옮김\)는 유효하지 않습니다\. 사서 검토 결과가 바뀌었습니다\./)
  })

  it('사서 확정으로 오배치가 된 도서에는 검토 기록과 수정·취소가 있고, 그사이 검토가 바뀌면 저장하지 않는다', async () => {
    const review = (await booksOf(3, 'C-03')).books!.find((b) => b.review)!.review!
    client.clear()
    const { show } = await misplaced((book) => ({
      ...book,
      observation: { ...book.observation, analysisStatus: 'REVIEW_REQUIRED' },
      review,
    }))
    const html = show()
    expect(textOf(html)).toContain('판정 사유 사서 식별 결과')
    expect(buttonsOf(html)).toEqual(expect.arrayContaining(['검토 수정', '검토 취소', '조치 완료']))
    expect(textOf(html)).not.toContain('검토 결과가 바뀌었습니다')
    const stale = show({ baseReview: { ...review, comment: '이전 값' } })
    expect(textOf(stale)).toContain('검토 결과가 바뀌었습니다. 바뀐 내용으로 다시 시작')
    expect(saveDisabled(stale)).toBe(true)
  })
})
