import { describe, expect, it } from 'vitest'
import { ERROR_CODE, isApiError } from '@/api/ApiError'
import { getMockEvaluationDetail } from '@/mocks/disposal/evaluationDetail'
import type { ConditionReportCreateRequest } from '@/types/conditionReport'
import { createSeedData, SEED_SESSION_IDS } from './seed'
import { createScanStore, type ScanStore } from './store'
import type { MockData } from './types'
import { finalizableSeed, relocateAll } from '@/test/relocate'

// 검토 저장·취소, 소재불명 확인, 오손 기록, 도서 조회, 평가 근거 상세의 Mock 규칙(Backend 0cd1628의 주요 규칙).

const NOW = Date.parse('2026-12-01T03:00:00Z')
const storeOf = (data: MockData = finalizableSeed(createSeedData())) => createScanStore(data, { now: () => NOW })
const { REVIEW_PARTIAL, REVIEW_COMPLETE, VISION_WAITING, COMPLETED_LATEST } = SEED_SESSION_IDS

/** 실패의 [상태, 코드] */
function failure(run: () => unknown): [number, string] {
  try {
    run()
  } catch (error) {
    if (isApiError(error)) return [error.status, error.code]
    throw error
  }
  throw new Error('실패하지 않았습니다')
}

/** 검토 중 회차의 미검토 관측, 자동 판정 관측, 어디에도 배정되지 않은 도서 */
function reviewScene(store: ScanStore) {
  const data = store.snapshot()
  const inSession = data.observations.filter((o) => o.sessionId === REVIEW_PARTIAL)
  const reviewedIds = new Set(data.reviews.map((r) => r.observationId))
  const pending = inSession.find((o) => o.analysisStatus === 'REVIEW_REQUIRED' && !reviewedIds.has(o.id))!
  const resolved = inSession.find((o) => o.analysisStatus === 'NORMAL' && o.bookId !== null)!
  const used = new Set([
    ...inSession.filter((o) => o.analysisStatus !== 'REVIEW_REQUIRED').map((o) => o.bookId),
    ...data.reviews.filter((r) => inSession.some((o) => o.id === r.observationId)).map((r) => r.finalBookId),
  ])
  const here = data.books.find((b) => !used.has(b.id) && b.expectedShelfId === pending.shelfId)!
  const elsewhere = data.books.find((b) => !used.has(b.id) && b.expectedShelfId !== pending.shelfId)!
  return { pending, resolved, here, elsewhere }
}

describe('검토 저장·취소', () => {
  it('도서를 확정하면 예상 서가에 따라 정상·오배치이고, 덮어쓰면 같은 기록을 바꾼다', () => {
    const store = storeOf()
    const { pending, here, elsewhere } = reviewScene(store)
    const before = store.getReviews(REVIEW_PARTIAL).summary
    const books = store.snapshot().books
    const observations = store.snapshot().observations

    const first = store.saveReview(REVIEW_PARTIAL, pending.id, { action: 'IDENTIFY_BOOK', finalBookId: here.id, comment: '  확인  ' })
    expect(first).toMatchObject({ finalStatus: 'NORMAL', comment: '확인', finalBook: { bookId: here.id } })
    const second = store.saveReview(REVIEW_PARTIAL, pending.id, { action: 'IDENTIFY_BOOK', finalBookId: elsewhere.id })
    expect(second).toMatchObject({ reviewId: first.reviewId, finalStatus: 'MISPLACED', comment: null })
    expect(store.getReviews(REVIEW_PARTIAL).summary).toEqual({
      ...before,
      reviewed: before.reviewed + 1,
      remaining: before.remaining - 1,
    })
    // 자동 분석 결과와 도서 원장은 바꾸지 않는다.
    expect(store.snapshot().books).toEqual(books)
    expect(store.snapshot().observations).toEqual(observations)
  })

  it.each([
    ['MARK_UNIDENTIFIED', 'UNIDENTIFIED'],
    ['EXCLUDE', 'EXCLUDED'],
  ] as const)('%s는 %s로 저장하고, 취소하면 미검토가 된다', (action, finalStatus) => {
    const store = storeOf()
    const { pending } = reviewScene(store)
    const before = store.getReviews(REVIEW_PARTIAL).summary

    expect(store.saveReview(REVIEW_PARTIAL, pending.id, { action })).toMatchObject({ finalStatus, finalBook: null })
    store.deleteReview(REVIEW_PARTIAL, pending.id)
    expect(store.getReviews(REVIEW_PARTIAL).summary).toEqual(before)
    expect(failure(() => store.deleteReview(REVIEW_PARTIAL, pending.id))).toEqual([404, ERROR_CODE.REVIEW_NOT_FOUND])
  })

  it('거절: 중복 도서, 검토 대상 아님, 검토 중이 아닌 회차, 없는 관측·도서, 잘못된 조합. 저장은 바뀌지 않는다', () => {
    const store = storeOf()
    const { pending, resolved, here } = reviewScene(store)
    const reviews = store.snapshot().reviews
    const save = (sessionId: number, observationId: number, request: Parameters<ScanStore['saveReview']>[2]) =>
      failure(() => store.saveReview(sessionId, observationId, request))
    const identify = (finalBookId: number) => ({ action: 'IDENTIFY_BOOK' as const, finalBookId })

    expect(save(REVIEW_PARTIAL, pending.id, identify(resolved.bookId!))).toEqual([409, ERROR_CODE.REVIEW_BOOK_ALREADY_ASSIGNED])
    expect(save(REVIEW_PARTIAL, resolved.id, identify(here.id))).toEqual([409, ERROR_CODE.REVIEW_NOT_REQUIRED])
    expect(save(VISION_WAITING, pending.id, identify(here.id))).toEqual([409, ERROR_CODE.REVIEW_SESSION_NOT_OPEN])
    expect(save(COMPLETED_LATEST, pending.id, identify(here.id))).toEqual([409, ERROR_CODE.REVIEW_SESSION_NOT_OPEN])
    expect(save(999, pending.id, identify(here.id))).toEqual([404, ERROR_CODE.SCAN_SESSION_NOT_FOUND])
    expect(save(REVIEW_COMPLETE, pending.id, identify(here.id))).toEqual([404, ERROR_CODE.SCAN_OBSERVATION_NOT_FOUND])
    expect(save(REVIEW_PARTIAL, pending.id, identify(999_999))).toEqual([404, ERROR_CODE.BOOK_NOT_FOUND])
    expect(save(REVIEW_PARTIAL, pending.id, { action: 'IDENTIFY_BOOK' })).toEqual([400, ERROR_CODE.INVALID_INPUT])
    expect(save(REVIEW_PARTIAL, pending.id, { action: 'EXCLUDE', finalBookId: here.id })).toEqual([400, ERROR_CODE.INVALID_INPUT])
    expect(save(REVIEW_PARTIAL, pending.id, { action: 'EXCLUDE', comment: 'a'.repeat(1001) })).toEqual([400, ERROR_CODE.INVALID_INPUT])
    expect(store.snapshot().reviews).toEqual(reviews)
  })

  it('남은 검토와 오배치 이동을 마치면 확정할 수 있고, 이동한 도서는 정상 배치 서가로 반영한다', () => {
    const store = storeOf()
    const { pending, elsewhere } = reviewScene(store)
    store.saveReview(REVIEW_PARTIAL, pending.id, { action: 'IDENTIFY_BOOK', finalBookId: elsewhere.id })

    relocateAll(store, REVIEW_PARTIAL)
    store.finalizeSession(REVIEW_PARTIAL)
    // 다른 서가의 도서를 확정해 오배치이므로 발견 서가가 아니라 정상 배치 서가다.
    const book = store.getBook(elsewhere.id)
    expect(book.expectedShelf?.id).not.toBe(pending.shelfId)
    expect(book.currentShelf?.id).toBe(book.expectedShelf?.id)
  })
})

describe('소재불명 확인', () => {
  it('상태와 메모를 덮어쓴다. 「찾음」이 아니면 도서는 바꾸지 않는다', () => {
    const store = storeOf()
    const target = store.getMissingCandidates(COMPLETED_LATEST).content[0]
    const total = store.getMissingCandidates(COMPLETED_LATEST).totalElements
    const books = store.snapshot().books

    expect(store.recordMissingCandidate(target.candidateId, { status: 'NOT_FOUND', note: ' 서가 확인 ' })).toMatchObject({
      status: 'NOT_FOUND',
      note: '서가 확인',
      reviewedAt: expect.any(String),
    })
    expect(store.getMissingCandidates(COMPLETED_LATEST).totalElements).toBe(total)
    expect(store.snapshot().books).toEqual(books)
  })

  it('처음 「찾음」으로 기록하면 도서를 정상 배치 서가에 두고 소재불명이던 도서는 정상으로 되돌린다', () => {
    const store = storeOf()
    const target = store.getMissingCandidates(COMPLETED_LATEST).content[0]
    const before = store.snapshot()
    const bookBefore = before.books.find((b) => b.id === target.book.bookId)!

    const response = store.recordMissingCandidate(target.candidateId, { status: 'FOUND', note: '  ' })
    expect(response).toMatchObject({
      status: 'FOUND',
      note: null,
      reviewedByName: expect.any(String),
      book: { currentShelfId: target.expectedShelfId, currentShelfCode: target.expectedShelfCode },
    })
    const after = store.snapshot()
    const bookAfter = after.books.find((b) => b.id === target.book.bookId)!
    expect(bookAfter.currentShelfId).toBe(bookBefore.expectedShelfId)
    expect(bookAfter.lifecycleStatus).toBe(bookBefore.lifecycleStatus === 'MISSING' ? 'NORMAL' : bookBefore.lifecycleStatus)
    // 다른 도서는 그대로다.
    expect(after.books.filter((b) => b.id !== bookAfter.id)).toEqual(before.books.filter((b) => b.id !== bookAfter.id))
    // 같은 결과를 다시 저장해도 도서는 다시 바뀌지 않는다.
    store.recordMissingCandidate(target.candidateId, { status: 'FOUND', note: '다시' })
    expect(store.snapshot().books).toEqual(after.books)
  })

  it.each<[string, (book: { expectedShelfId: number | null; loanStatus: string; lifecycleStatus: string }) => void, string]>([
    ['정상 배치 서가가 없는 도서', (b) => (b.expectedShelfId = null), ERROR_CODE.MISSING_BOOK_NO_EXPECTED_SHELF],
    ['대출 중인 도서', (b) => (b.loanStatus = 'ON_LOAN'), ERROR_CODE.MISSING_BOOK_NOT_RESTORABLE],
    ['제적된 도서', (b) => (b.lifecycleStatus = 'DISPOSED'), ERROR_CODE.MISSING_BOOK_NOT_RESTORABLE],
  ])('「찾음」 거절: %s는 후보도 저장하지 않는다', (_label, change, code) => {
    const data = createSeedData()
    const store = createScanStore(data)
    const target = store.getMissingCandidates(COMPLETED_LATEST).content[0]
    const book = data.books.find((b) => b.id === target.book.bookId)!
    change(book)
    const rejecting = createScanStore(data)
    expect(failure(() => rejecting.recordMissingCandidate(target.candidateId, { status: 'FOUND' }))).toEqual([409, code])
    expect(rejecting.getMissingCandidates(COMPLETED_LATEST).content[0].status).toBe('PENDING')
  })

  it('「찾음」 거절: 후보를 만든 뒤 정상 배치 서가가 바뀌었다', () => {
    const data = createSeedData()
    const store = createScanStore(data)
    const target = store.getMissingCandidates(COMPLETED_LATEST).content[0]
    const book = data.books.find((b) => b.id === target.book.bookId)!
    book.expectedShelfId = (book.expectedShelfId ?? 0) + 1000
    expect(failure(() => createScanStore(data).recordMissingCandidate(target.candidateId, { status: 'FOUND' }))).toEqual([
      409,
      ERROR_CODE.MISSING_EXPECTED_SHELF_CHANGED,
    ])
  })

  it('거절: PENDING, 긴 메모, 없는 후보', () => {
    const store = storeOf()
    const { candidateId } = store.getMissingCandidates(COMPLETED_LATEST).content[0]

    expect(failure(() => store.recordMissingCandidate(candidateId, { status: 'PENDING' as never }))).toEqual([400, ERROR_CODE.INVALID_INPUT])
    expect(failure(() => store.recordMissingCandidate(candidateId, { status: 'FOUND', note: 'a'.repeat(1001) }))).toEqual([400, ERROR_CODE.INVALID_INPUT])
    expect(failure(() => store.recordMissingCandidate(999_999, { status: 'FOUND' }))).toEqual([404, ERROR_CODE.MISSING_CANDIDATE_NOT_FOUND])
  })
})

describe('오손 기록', () => {
  const report: ConditionReportCreateRequest = { conditionType: 'TORN', severity: 'HIGH', note: '표지 파손' }

  it('같은 내용도 따로 쌓이고 최신순이며, 도서 상태는 그대로다', () => {
    const store = storeOf()
    const books = store.snapshot().books
    const first = store.createConditionReport(1, report)
    const second = store.createConditionReport(1, report)

    expect(store.getConditionReports(1).map((r) => r.id)).toEqual([second.id, first.id])
    expect(first).toMatchObject({ bookId: 1, scanSessionId: null, reporterName: expect.any(String), imageUrl: null })
    expect(store.getConditionReports(2)).toEqual([])
    expect(store.snapshot().books).toEqual(books)
  })

  it('회차를 삭제하면 기록은 남고 회차 연결만 해제한다', () => {
    const store = storeOf()
    store.createConditionReport(1, { ...report, scanSessionId: VISION_WAITING })
    store.deleteSession(VISION_WAITING)
    expect(store.getConditionReports(1)).toMatchObject([{ scanSessionId: null }])
  })

  it('거절: 없는 도서·회차, 잘못된 분류와 주소, 긴 메모', () => {
    const store = storeOf()
    const create = (bookId: number, over: Partial<ConditionReportCreateRequest>) =>
      failure(() => store.createConditionReport(bookId, { ...report, ...over }))

    expect(create(999_999, {})).toEqual([404, ERROR_CODE.BOOK_NOT_FOUND])
    expect(create(1, { scanSessionId: 999 })).toEqual([404, ERROR_CODE.SCAN_SESSION_NOT_FOUND])
    expect(create(1, { conditionType: 'LOST' as never })).toEqual([400, ERROR_CODE.INVALID_INPUT])
    expect(create(1, { imageUrl: 'ftp://x' })).toEqual([400, ERROR_CODE.INVALID_INPUT])
    expect(create(1, { note: 'a'.repeat(2001) })).toEqual([400, ERROR_CODE.INVALID_INPUT])
    expect(store.getConditionReports(1)).toEqual([])
  })
})

describe('도서 검색·상세', () => {
  it('서명·등록번호·청구기호를 대소문자 없이 찾고 상태와 대출 상태를 함께 돌려준다', () => {
    const store = storeOf()
    const book = store.getBook(1)
    for (const keyword of [book.title, book.registrationNo.toLowerCase(), book.callNumberRaw!]) {
      expect(store.searchBooks(keyword, 0, 20).totalElements, keyword).toBeGreaterThan(0)
    }
    expect(store.searchBooks(book.registrationNo, 0, 20).content).toMatchObject([
      { id: 1, lifecycleStatus: book.lifecycleStatus, loanStatus: book.loanStatus },
    ])
    const page = store.searchBooks('', 1, 20)
    expect([page.page, page.size, page.content.length]).toEqual([1, 20, 20])
  })

  it('상세는 정상 배치 서가와 복본 정보를 담고, 없는 도서는 BOOK_001이다', () => {
    const store = storeOf()
    const stored = store.snapshot().books.find((b) => b.id === 1)!
    expect(store.getBook(1)).toMatchObject({
      copyNumber: stored.copyNumber,
      bookWidthCm: stored.widthCm,
      expectedShelf: { id: stored.expectedShelfId },
    })
    expect(failure(() => store.getBook(999_999))).toEqual([404, ERROR_CODE.BOOK_NOT_FOUND])
  })
})

describe('평가 근거 상세', () => {
  const find = (store: ScanStore, status: string, bookId?: number) =>
    store.snapshot().evaluations.find((e) => e.sessionId === COMPLETED_LATEST && e.candidateStatus === status && (bookId === undefined || e.bookId === bookId))!

  it('저장된 종합 점수·판정을 그대로 쓰고, 평가축 다섯 개를 주체별로 담는다', () => {
    const store = storeOf()
    const e = find(store, 'DISPOSAL_REVIEW')
    const detail = getMockEvaluationDetail(store.snapshot(), COMPLETED_LATEST, e.bookId)

    expect(detail.composite).toMatchObject({ evaluationId: e.id, finalScore: e.finalScore, candidateStatus: 'DISPOSAL_REVIEW' })
    expect(detail.axes.map((a) => [a.criterionType, a.evaluatorType])).toEqual([
      ['DEMAND', 'BACKEND'],
      ['RARITY', 'JEV'],
      ['DUPLICATION', 'BACKEND'],
      ['CONTENT_VALIDITY', 'JEV'],
      ['PHYSICAL_CONDITION', 'BACKEND'],
    ])
    expect(detail.jev!.evaluatedAt < detail.composite.evaluatedAt).toBe(true)
    for (const axis of detail.axes) {
      expect(axis.probabilityDistribution === null).toBe(axis.evaluatorType === 'BACKEND')
    }
  })

  it('평가 불가: JEV가 없으면 JEV 축이 빠지고, 나중에 저장된 JEV는 종합 평가보다 늦다', () => {
    const store = storeOf()
    const without = getMockEvaluationDetail(store.snapshot(), COMPLETED_LATEST, find(store, 'NOT_EVALUABLE', 222).bookId)
    expect(without.jev).toBeNull()
    expect(without.composite.finalScore).toBeNull()
    expect(without.axes).toHaveLength(3)

    const late = getMockEvaluationDetail(store.snapshot(), COMPLETED_LATEST, 293)
    expect(late.composite.finalScore).toBeNull()
    expect(late.axes).toHaveLength(5)
    expect(late.jev!.evaluatedAt > late.composite.evaluatedAt).toBe(true)
  })

  it('거절: 평가 결과 없음, 없는 회차', () => {
    const store = storeOf()
    const data = store.snapshot()
    expect(failure(() => getMockEvaluationDetail(data, REVIEW_PARTIAL, 1))).toEqual([404, ERROR_CODE.EVALUATION_NOT_FOUND])
    expect(failure(() => getMockEvaluationDetail(data, 999, 1))).toEqual([404, ERROR_CODE.SCAN_SESSION_NOT_FOUND])
  })
})
