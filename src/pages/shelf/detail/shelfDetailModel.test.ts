import { addMonitorDemo } from '@/mocks/scan/monitorDemo'
import { suggestedPosition } from './shelfBookOrder'
import { describe, expect, it } from 'vitest'
import { collectFindings } from '@/mocks/scan/finalize'
import { createSeedData } from '@/mocks/scan/seed'
import { createScanStore, type ScanStore } from '@/mocks/scan/store'
import type { MockData } from '@/mocks/scan/types'
import type { EvaluationSummary } from '@/types/scan/evaluation'
import { NOT_PRODUCED, buildShelfMapModel, type Source } from '../shelfMapModel'
import { compareCallNumbers, parseCallNumber } from './missingPosition'
import { browseOrder } from './shelfLayout'
import {
  bookAppearance,
  buildShelfDetail,
  type ShelfBook,
  type ShelfDetailModel,
  type ShelfDetailSources,
} from './shelfDetailModel'
import { finalizableSeed, relocateAll } from '@/test/relocate'

const ready = <T>(data: T): Source<T> & { status: 'ready' } => ({ status: 'ready', data, stale: false })

/** 화면이 조회하는 것과 같은 방식으로 한 서가의 상세를 만든다. */
function detailOf(
  store: ScanStore,
  sessionId: number,
  shelfCode: string,
  overrides: Partial<ShelfDetailSources> & { evaluation?: Source<EvaluationSummary> } = {},
) {
  const session = store.getSession(sessionId)
  const shelves = ready(store.getShelves({ zone: session.zone!, includeInactive: true }))
  const shelfId = shelves.data.find((s) => s.shelfCode === shelfCode)!.id
  const analysis = ready(store.getAnalysis(sessionId))
  const completed = session.status === 'COMPLETED'
  const missing = completed ? ready(store.getMissingCandidates(sessionId, { size: 100 }).content) : NOT_PRODUCED
  const disposal = overrides.disposal ?? (completed ? ready(store.getDisposalCandidatesByShelf(sessionId)) : NOT_PRODUCED)
  const { evaluation = completed ? ready(store.getDisposalCandidates(sessionId).summary) : NOT_PRODUCED, ...rest } =
    overrides
  const reviews = overrides.reviews ?? ready(store.getReviews(sessionId, { size: 100 }).items.content)
  const finalized = completed
  const target = analysis.data.shelves.find((s) => s.shelfId === shelfId)
  const observations =
    rest.observations ??
    (target?.scanStatus === 'RESULT_RECEIVED' ? ready(store.getShelfObservations(sessionId, shelfId)) : NOT_PRODUCED)
  const map = buildShelfMapModel({
    shelves,
    analysis,
    reviews,
    finalized,
    missing,
    disposal,
    evaluation,
    observations: new Map([[shelfId, observations]]),
  })
  const model = buildShelfDetail(map, 'loading', shelfId, {
    observations,
    reviews,
    finalized,
    missing,
    disposal,
    analysisStatus: 'ready',
    ...rest,
  })
  return { model, map, shelfId }
}

function shelfModel(model: ShelfDetailModel) {
  if (model.kind !== 'shelf') throw new Error(`서가 모델이 필요합니다: ${model.kind}`)
  return model
}

const seedStore = (data: MockData = createSeedData()) => createScanStore(data)

const NOW = Date.parse('2026-11-26T03:00:00Z')
const identified = (status: string) => status === 'NORMAL' || status === 'MISPLACED'
const bookOf = (books: readonly ShelfBook[] | null, observationId: number) =>
  books!.find((b) => b.observationId === observationId)!
const shelfCodeOf = (store: ScanStore, observationId: number) => {
  const data = store.snapshot()
  const { shelfId } = data.observations.find((o) => o.id === observationId)!
  return data.shelves.find((s) => s.id === shelfId)!.shelfCode
}

/** 회차를 확정하고, 확인한 도서 전부를 평가해 지정한 도서만 폐기 검토 후보로 만든 저장소 */
function evaluatedStore(sessionId: number, candidates: number[]) {
  const first = createScanStore(finalizableSeed(createSeedData()), { now: () => NOW })
  relocateAll(first, sessionId)
  first.finalizeSession(sessionId)
  const data = first.snapshot()
  // 평가 결과는 아래에서 직접 만든다. 확정이 시작한 가치평가 실행은 이어받지 않는다.
  delete data.evaluationRuns
  delete data.evaluationRunStates
  const confirmed = [...collectFindings(data, sessionId).keys()]
  expect(confirmed).toEqual(expect.arrayContaining(candidates))
  const nextId = Math.max(...data.evaluations.map((e) => e.id)) + 1
  data.evaluations.push(
    ...confirmed.map((bookId, index) => ({
      id: nextId + index,
      sessionId,
      bookId,
      finalScore: candidates.includes(bookId) ? 80 : 10,
      candidateStatus: candidates.includes(bookId) ? ('DISPOSAL_REVIEW' as const) : ('KEEP' as const),
      profileVersion: data.evaluations[0].profileVersion,
      evaluatedAt: '2026-11-26T13:00:00',
    })),
  )
  return seedStore(data)
}

/** 서가에 놓지 않는 검토 결과(식별 불가·제외) */
const hiddenOf = (store: ScanStore, sessionId: number, shelfId: number) =>
  store
    .getReviews(sessionId, { size: 100 })
    .items.content.filter((item) => item.shelfId === shelfId)
    .flatMap((item) =>
      item.review && ['UNIDENTIFIED', 'EXCLUDED'].includes(item.review.finalStatus) ? [item.review.finalStatus] : [],
    )

describe('시드 전체의 정합성', () => {
  it('모든 회차의 모든 서가에서 상세의 도서와 후보가 배치도의 서가별 집계와 같다', () => {
    const store = seedStore()
    const data = createSeedData()
    let checked = 0
    for (const session of data.sessions) {
      const flagged = new Set<number>()
      for (const { shelfCode } of data.shelves.filter((s) => s.zone === session.zone && s.active)) {
        const { model, map, shelfId } = detailOf(store, session.id, shelfCode)
        const { entry, books, scene, missing, disposal } = shelfModel(model)
        expect(map.kind === 'map' && entry).toEqual(map.kind === 'map' && map.entries.find((e) => e.shelfId === shelfId))

        if (entry.counts) {
          const count = (status: string) => books!.filter((b) => b.status === status).length
          const reviewed = hiddenOf(store, session.id, shelfId)
          const hidden = (status: string) => reviewed.filter((value) => value === status).length
          expect({
            total: books!.length + hidden('UNIDENTIFIED'),
            normal: count('NORMAL'),
            misplaced: count('MISPLACED'),
            reviewRequired: count('REVIEW_REQUIRED'),
            unidentified: hidden('UNIDENTIFIED'),
            unconfirmed: count('UNCONFIRMED'),
            excluded: hidden('EXCLUDED'),
          }).toEqual(entry.counts)
          expect(count('UNCONFIRMED')).toBe(0)
          if (session.status === 'COMPLETED') expect(count('REVIEW_REQUIRED')).toBe(0)
          // 요약의 정상 건수는 서가에 폐기 검토 표시 없이 놓인 정상 도서의 수다.
          expect(entry.normal).toBe(books!.filter((b) => b.status === 'NORMAL' && b.disposalCandidate !== true).length)
          checked += 1
        } else expect(books).toBeNull()

        // 가운데 단은 놓는 관측 도서와 하나씩 대응한다.
        expect(scene.tiers[1].books.map((b) => 'observationId' in b && b.observationId)).toEqual(
          (books ?? []).map((b) => b.observationId),
        )
        expect(missing?.length ?? null).toBe(entry.missing ? entry.missing.total + entry.missing.closed : null)
        expect(disposal?.assigned.length ?? null).toBe(entry.disposal)
        // 폐기 검토는 도서가 확정된 상태에만 있다.
        const candidates = (books ?? []).filter((b) => b.disposalCandidate)
        expect(candidates.filter((b) => !identified(b.status))).toEqual([])
        for (const b of candidates) flagged.add(b.book!.bookId)
        // 소재불명 후보는 이 서가에서 확인한 도서가 아니다.
        const observed = new Set((books ?? []).filter((b) => identified(b.status)).map((b) => b.book!.bookId))
        expect((missing ?? []).filter((c) => observed.has(c.book.bookId))).toEqual([])
      }
      // 확정 회차의 후보는 모두 어느 서가의 관측에 표시된다.
      if (session.status === 'COMPLETED') {
        expect(flagged.size).toBe(store.getDisposalCandidatesByShelf(session.id).totalCandidates)
      }
    }
    expect(checked).toBeGreaterThan(50)
  })
})

describe('책의 표시', () => {
  it.each<[Parameters<typeof bookAppearance>, string, string[]]>([
    [['NORMAL', false], 'plain', []],
    [['NORMAL', null], 'plain', []],
    [['NORMAL', true], 'disposal', ['disposal']],
    [['MISPLACED', false], 'misplaced', ['misplaced']],
    [['MISPLACED', true], 'misplaced', ['misplaced', 'disposal']],
    [['REVIEW_REQUIRED', true], 'reviewRequired', ['reviewRequired']],
    [['UNCONFIRMED', true], 'unconfirmed', []],
  ])('%j은 %s 색이다', (args, fill, markers) => {
    expect(bookAppearance(...args)).toEqual({ fill, markers })
  })

  it('확정 회차의 서가는 정상, 오배치, 폐기 검토 도서와 소재불명 후보를 구분한다', () => {
    const { books, missing, disposal } = shelfModel(detailOf(seedStore(), 5, 'A-02').model)

    expect(new Set(books!.map((b) => b.appearance.fill))).toEqual(new Set(['plain', 'misplaced', 'disposal']))
    // 식별 불가 관측은 서가에 놓지 않는다.
    expect(books!.some((b) => b.observationId === 271)).toBe(false)
    expect(missing).toHaveLength(1)
    expect(disposal!.assigned.every((b) => b.observedHere)).toBe(true)
    expect(disposal!.observedFromOtherShelves).toBe(0)
  })

  it('오배치인 폐기 검토 도서는 두 표시를 함께 가진다', () => {
    const { books } = shelfModel(detailOf(seedStore(), 5, 'A-01').model)
    expect(books!.filter((b) => b.appearance.markers.length === 2).map((b) => b.appearance)).toEqual([
      { fill: 'misplaced', markers: ['misplaced', 'disposal'] },
    ])
  })

  it('라벨 원문은 확인용 검토 전 미식별 관측 한 건에만 있다', () => {
    const data = createSeedData()
    const labeled = data.observations.filter((o) => o.detectedLabelRaw !== null)
    expect(labeled.map((o) => [o.sessionId, o.statusReason, o.bookId])).toEqual([[2, 'NO_MATCH', null]])
    expect(data.reviews.some((r) => r.observationId === labeled[0].id)).toBe(false)
  })
})

describe('사서 검토 결과를 반영한 상태', () => {
  const statusOf = (store: ScanStore, sessionId: number, observationId: number) => {
    const model = shelfModel(detailOf(store, sessionId, shelfCodeOf(store, observationId)).model)
    const book = bookOf(model.books, observationId)
    return book && [book.status, book.book?.bookId ?? null, book.appearance.fill]
  }

  it('검토 전에는 자동 분석 결과와 자동 매칭 도서를 보여 준다', () => {
    const store = seedStore()
    expect(statusOf(store, 2, 42)).toEqual(['REVIEW_REQUIRED', null, 'reviewRequired'])
    // 검토 대상이 아닌 자동 정상·오배치 관측
    const { books } = shelfModel(detailOf(store, 5, 'A-02').model)
    for (const status of ['NORMAL', 'MISPLACED'] as const) {
      const automatic = books!.find((b) => b.observation.analysisStatus === status)!
      expect(automatic).toMatchObject({ status, review: null, book: { bookId: automatic.observation.bookId } })
      expect(automatic.bookDetail).toBe(automatic.observation.matchedBook)
    }
  })

  it.each<[number, string, number | null, string]>([
    [148, 'NORMAL', 129, 'plain'],
    [213, 'NORMAL', 418, 'plain'],
    [183, 'MISPLACED', 132, 'misplaced'],
  ])('관측 %i은 검토 결과 %s로 표시하고 자동 분석 원본은 그대로 둔다', (observationId, status, bookId, fill) => {
    const store = seedStore()
    expect(statusOf(store, 3, observationId)).toEqual([status, bookId, fill])
    const model = shelfModel(detailOf(store, 3, shelfCodeOf(store, observationId)).model)
    expect(bookOf(model.books, observationId).observation.analysisStatus).toBe('REVIEW_REQUIRED')
  })

  it('사서가 확정한 도서가 자동 매칭 도서와 다르면 추가 정보는 알 수 없다', () => {
    const model = shelfModel(detailOf(seedStore(), 3, 'C-03').model)
    const book = bookOf(model.books, 213)
    expect([book.observation.bookId, book.book!.bookId, book.bookDetail]).toEqual([null, 418, null])
    expect(book.review!.finalStatus).toBe('NORMAL')
  })

  it.each([
    [143, 'UNIDENTIFIED'],
    [188, 'EXCLUDED'],
  ])('관측 %i(%s)은 과거 기록이 있어도 서가에 놓지 않는다', (observationId, finalStatus) => {
    const store = seedStore()
    const model = shelfModel(detailOf(store, 3, shelfCodeOf(store, observationId)).model)

    const stored = store.getReviews(3, { size: 100 }).items.content.find((i) => i.observationId === observationId)!
    expect(stored.review!.finalStatus).toBe(finalStatus)
    expect(bookOf(model.books, observationId)).toBeUndefined()
    expect(model.scene.tiers[1].books).toHaveLength(model.books!.length)
    // 숨긴 관측은 정상 건수에 넣지 않는다. 정상은 서가에 놓은 정상 도서만 센다.
    expect(model.entry.counts!.normal).toBe(model.books!.filter((b) => b.status === 'NORMAL').length)
  })

  it.each(['loading', 'error'] as const)('검토 결과가 %s이면 검토 대상만 미확인이다', (status) => {
    const known = shelfModel(detailOf(seedStore(), 5, 'A-02').model)
    const model = shelfModel(detailOf(seedStore(), 5, 'A-02', { reviews: { status } }).model)

    const unconfirmed = model.books!.filter((b) => b.status === 'UNCONFIRMED')
    expect(unconfirmed.map((b) => [b.observation.analysisStatus, b.book, b.disposalCandidate])).toEqual([
      ['REVIEW_REQUIRED', null, null],
    ])
    expect(model.entry.counts).toMatchObject({ unconfirmed: 1, reviewRequired: 0, unidentified: 0 })
    expect(model.entry.counts!.normal).toBe(known.entry.counts!.normal)
    expect(model.disposal!.observedFromOtherShelves).toBeNull()
  })

  it('확정 전에 받은 검토 목록을 확정 회차에 쓰면 검토 전이 아니라 미확인이다', () => {
    const stale = seedStore().getReviews(5, { size: 100 }).items.content.map((item) => ({ ...item, review: null }))
    const { books } = shelfModel(detailOf(seedStore(), 5, 'A-02', { reviews: ready(stale) }).model)
    expect(books!.filter((b) => b.observation.analysisStatus === 'REVIEW_REQUIRED').map((b) => b.status)).toEqual([
      'UNCONFIRMED',
    ])
  })
})

describe('사서가 식별한 도서의 폐기 검토', () => {
  it('확정한 도서가 후보이면 그 관측에 표시하고 예상 서가의 후보를 관측한 것으로 센다', () => {
    const store = evaluatedStore(3, [418])
    const model = shelfModel(detailOf(store, 3, 'C-03').model)

    expect(bookOf(model.books, 213)).toMatchObject({
      status: 'NORMAL',
      disposalCandidate: true,
      appearance: { fill: 'disposal', markers: ['disposal'] },
    })
    expect(model.entry.disposal).toBe(1)
    expect(model.disposal!.assigned.map((b) => [b.bookId, b.observedHere])).toEqual([[418, true]])
    expect(model.disposal!.observedFromOtherShelves).toBe(0)
    expect(model.books!.filter((b) => b.disposalCandidate === false)).toHaveLength(model.books!.length - 1)
  })

  it('오배치로 확정한 후보는 두 표시를 가진다', () => {
    const store = evaluatedStore(3, [132])
    const model = shelfModel(detailOf(store, 3, shelfCodeOf(store, 183)).model)
    expect(bookOf(model.books, 183).appearance).toEqual({ fill: 'misplaced', markers: ['misplaced', 'disposal'] })
  })

  it('같은 도서를 자동 매칭했던 관측이라도 확정한 관측에만 표시한다', () => {
    const store = evaluatedStore(3, [135])
    const confirmed = shelfModel(detailOf(store, 3, shelfCodeOf(store, 153)).model)
    expect(bookOf(confirmed.books, 153).disposalCandidate).toBe(true)

    const excluded = shelfModel(detailOf(store, 3, shelfCodeOf(store, 188)).model)
    expect(createSeedData().observations.find((o) => o.id === 188)!.bookId).toBe(135)
    expect(excluded.books!.filter((b) => b.disposalCandidate)).toEqual([])
    expect(excluded.disposal?.observedFromOtherShelves ?? 0).toBe(0)
  })
})

describe('평가 현황에 따른 후보 여부', () => {
  /** 서가의 확정 도서 가운데 후보 목록에 없는 것의 판정 */
  const others = (model: ReturnType<typeof shelfModel>) =>
    new Set(model.books!.filter((b) => identified(b.status) && b.disposalCandidate !== true).map((b) => b.disposalCandidate))

  it.each(['loading', 'error'] as const)(
    '평가 현황이 %s이고 후보 목록이 비었으면 후보가 아니라고 하지 않는다',
    (status) => {
      const model = shelfModel(detailOf(seedStore(), 7, 'A-02', { evaluation: { status } }).model)

      expect(model.evaluation).toBe(status)
      expect(others(model)).toEqual(new Set([null]))
      expect([model.entry.disposal, model.disposal]).toEqual([null, null])
    },
  )

  it.each(['loading', 'error'] as const)('평가 현황이 %s이어도 목록의 후보는 표시한다', (status) => {
    const model = shelfModel(detailOf(seedStore(), 5, 'A-02', { evaluation: { status } }).model)

    expect(model.books!.some((b) => b.disposalCandidate === true)).toBe(true)
    expect(others(model)).toEqual(new Set([null]))
    expect(model.entry.disposal).toBeGreaterThan(0)
    expect(model.disposal!.observedFromOtherShelves).toBeNull()
  })

  it.each<[number, string, string]>([
    [121, 'C-01', 'none'],
    [7, 'A-02', 'allNotEvaluable'],
  ])('회차 %i(%s, %s)은 후보 여부를 알 수 없다', (sessionId, code, state) => {
    const model = shelfModel(detailOf(seedStore(), sessionId, code).model)

    expect(model.evaluation).toBe(state)
    expect(others(model)).toEqual(new Set([null]))
    expect(model.disposal).toBeNull()
  })

  it('일부 평가 불가 회차는 후보가 아닌 도서를 구분하지 못하지만 후보 권수는 센다', () => {
    const model = shelfModel(detailOf(seedStore(), 5, 'A-02').model)

    expect(model.evaluation).toBe('partial')
    expect(others(model)).toEqual(new Set([null]))
    expect(model.disposal!.observedFromOtherShelves).toBe(0)
  })

  it('평가 불가 없이 평가한 회차만 후보가 아니라고 하고 0권을 센다', () => {
    const model = shelfModel(detailOf(seedStore(), 120, 'B-01').model)

    expect(model.evaluation).toBe('complete')
    expect(others(model)).toEqual(new Set([false]))
    expect([model.entry.disposal, model.disposal!.assigned, model.disposal!.observedFromOtherShelves]).toEqual([0, [], 0])
  })
})

describe('후보 목록이 전부가 아닐 때의 후보 여부', () => {
  /** 회차 5의 A-02. 평가 불가 없이 평가한 것으로 만들고, 서가의 후보 한 권을 목록에서 뺄 수 있다. */
  function scene() {
    const store = seedStore()
    const list = store.getDisposalCandidatesByShelf(5)
    const summary = { ...store.getDisposalCandidates(5).summary, notEvaluable: 0 }
    const before = shelfModel(detailOf(store, 5, 'A-02').model)
    const dropped = before.books!.find((b) => b.disposalCandidate)!.book!.bookId
    const shelves = list.shelves.map((group) => {
      const books = group.books.filter((b) => b.bookId !== dropped)
      return { ...group, books, candidateCount: books.length }
    })
    const open = (disposal: typeof list, evaluation = summary) => {
      const { model, map } = detailOf(store, 5, 'A-02', { disposal: ready(disposal), evaluation: ready(evaluation) })
      if (map.kind !== 'map') throw new Error('배치도 모델이 필요합니다')
      return { detail: shelfModel(model), verified: map.candidatesVerified }
    }
    return { list, summary, dropped, shelves, open }
  }
  const flags = (detail: ReturnType<typeof shelfModel>, bookId: number) =>
    detail.books!.filter((b) => b.book?.bookId === bookId).map((b) => b.disposalCandidate)
  const unlisted = (detail: ReturnType<typeof shelfModel>) =>
    new Set(detail.books!.filter((b) => identified(b.status) && b.disposalCandidate !== true).map((b) => b.disposalCandidate))

  it('목록이 전부이고 평가 불가가 없으면 후보는 true, 나머지는 false다', () => {
    const { list, dropped, open } = scene()
    const { detail, verified } = open(list)

    expect(verified).toBe(true)
    expect(flags(detail, dropped)).toEqual([true])
    expect(unlisted(detail)).toEqual(new Set([false]))
    expect(detail.disposal!.observedFromOtherShelves).toBe(0)
  })

  it.each<[string, (s: ReturnType<typeof scene>) => Parameters<ReturnType<typeof scene>['open']>]>([
    ['목록이 후보 수보다 적으면', (s) => [{ ...s.list, shelves: s.shelves }]],
    [
      '평가 현황의 폐기 검토 수가 목록보다 많으면',
      (s) => [{ totalCandidates: s.list.totalCandidates - 1, shelves: s.shelves }],
    ],
    [
      '평가 현황의 폐기 검토 수가 목록보다 적으면',
      (s) => [{ totalCandidates: s.list.totalCandidates - 1, shelves: s.shelves }, { ...s.summary, disposalReview: s.summary.disposalReview - 2 }],
    ],
  ])('%s 목록에 없는 도서를 후보가 아니라고 하지 않는다', (_label, args) => {
    const s = scene()
    const { detail, verified } = s.open(...args(s))

    expect(verified).toBe(false)
    expect(detail.evaluation).toBe('complete')
    expect(flags(detail, s.dropped)).toEqual([null])
    expect(unlisted(detail)).toEqual(new Set([null]))
    // 배치도의 정상 건수와 모순되지 않는다.
    expect(detail.entry.normal).toBe('mismatch')
    expect(detail.disposal!.observedFromOtherShelves).toBeNull()
    // 목록에 있는 후보의 표시는 그대로다.
    const listed = new Set(s.shelves.flatMap((g) => g.books.map((b) => b.bookId)))
    const known = detail.books!.filter((b) => identified(b.status) && listed.has(b.book!.bookId))
    expect(known.length).toBeGreaterThan(0)
    expect(known.every((b) => b.disposalCandidate === true && b.appearance.markers.includes('disposal'))).toBe(true)
  })

  it('일부 평가 불가 회차도 목록이 전부가 아니면 다른 서가 후보 권수를 세지 않는다', () => {
    const s = scene()
    const partial = { ...s.summary, notEvaluable: 1 }

    const full = s.open(s.list, partial).detail
    const short = s.open({ ...s.list, shelves: s.shelves }, partial).detail

    expect([full.evaluation, full.disposal!.observedFromOtherShelves]).toEqual(['partial', 0])
    expect([short.evaluation, short.disposal!.observedFromOtherShelves]).toEqual(['partial', null])
  })
})

describe('폐기 검토 후보의 두 기준', () => {
  it('현재 서가가 바뀐 후보는 권수에서는 옮겨 간 서가에, 책 표시는 관측한 서가에 남는다', () => {
    const data = createSeedData()
    const before = shelfModel(detailOf(seedStore(), 5, 'A-02').model)
    const moved = before.books!.find((b) => b.disposalCandidate)!.observation.bookId!
    const shelfIdOf = (code: string) => data.shelves.find((s) => s.shelfCode === code)!.id
    data.books.find((b) => b.id === moved)!.currentShelfId = shelfIdOf('A-03')
    const store = seedStore(data)

    const from = shelfModel(detailOf(store, 5, 'A-02').model)
    expect(from.entry.disposal).toBe(before.entry.disposal! - 1)
    expect(from.disposal!.assigned.map((b) => b.bookId)).not.toContain(moved)
    expect(from.disposal!.observedFromOtherShelves).toBe(1)
    expect(from.books!.find((b) => b.observation.bookId === moved)!.disposalCandidate).toBe(true)

    const to = shelfModel(detailOf(store, 5, 'A-03').model)
    expect(to.disposal!.assigned.find((b) => b.bookId === moved)!.observedHere).toBe(false)
    expect(to.books!.map((b) => b.observation.bookId)).not.toContain(moved)
  })

  it('같은 도서를 두 번 관측하면 책은 둘이고 후보는 한 권이다', () => {
    const store = seedStore()
    const base = store.getShelfObservations(5, detailOf(store, 5, 'A-02').shelfId)
    const candidate = shelfModel(detailOf(store, 5, 'A-02').model).books!.find((b) => b.disposalCandidate)!
    const again = { ...candidate.observation, observationId: 999_999, detectedOrder: 999 }
    const observations = ready({ ...base, observations: [...base.observations, again] })
    // 후보의 현재 서가가 다른 서가인 경우에도 한 권으로 센다.
    const byShelf = store.getDisposalCandidatesByShelf(5)
    const elsewhere = {
      ...byShelf,
      shelves: byShelf.shelves.map((group) => ({
        ...group,
        shelf: group.shelf && { ...group.shelf, shelfId: group.shelf.shelfId + 1000 },
      })),
    }

    const same = shelfModel(detailOf(store, 5, 'A-02', { observations }).model)
    expect(same.books!.filter((b) => b.observation.bookId === candidate.observation.bookId)).toHaveLength(2)
    expect(new Set(same.books!.map((b) => b.observationId)).size).toBe(same.books!.length)
    expect(same.disposal!.assigned.filter((b) => b.bookId === candidate.observation.bookId)).toHaveLength(1)

    const other = shelfModel(
      detailOf(store, 5, 'A-02', { observations, disposal: ready(elsewhere) }).model,
    )
    const flagged = other.books!.filter((b) => b.disposalCandidate)
    expect(other.disposal!.observedFromOtherShelves).toBe(flagged.length - 1)
  })
})

describe('알 수 없는 값', () => {
  it('확정 전 회차는 후보를 0건이나 대상 아님으로 만들지 않는다', () => {
    const { books, missing, disposal } = shelfModel(detailOf(seedStore(), 3, 'C-01').model)

    expect(books!.length).toBeGreaterThan(0)
    expect(books!.every((b) => b.disposalCandidate === null)).toBe(true)
    expect([missing, disposal]).toEqual([null, null])
  })

  it('저장된 평가가 없으면 후보 여부를 알 수 없다', () => {
    const store = seedStore()
    const { books, disposal, evaluation } = shelfModel(detailOf(store, 121, 'C-01').model)

    expect(evaluation).toBe('none')
    expect(books!.every((b) => b.disposalCandidate === null)).toBe(true)
    expect(disposal).toBeNull()
  })

  it('폐기 검토 후보를 조회하지 못해도 관측 도서는 보여 준다', () => {
    const { books, disposal } = shelfModel(detailOf(seedStore(), 5, 'A-02', { disposal: { status: 'error' } }).model)

    expect(books!.length).toBeGreaterThan(0)
    expect(books!.every((b) => b.disposalCandidate === null)).toBe(true)
    expect(disposal).toBeNull()
  })

  it.each(['loading', 'error'] as const)('관측 목록이 %s이면 0건이 아니라 모름이다', (status) => {
    const model = shelfModel(detailOf(seedStore(), 5, 'A-02', { observations: { status } }).model)

    expect([model.books, model.observationStatus]).toEqual([null, status])
    expect(model.scene.tiers[1].books).toEqual([])
    expect(model.disposal!.assigned.every((b) => b.observedHere === null)).toBe(true)
    expect(model.disposal!.observedFromOtherShelves).toBeNull()
  })

  it('관측 0건은 빈 목록이고, 수신 대기는 모름이다', () => {
    const zero = shelfModel(detailOf(seedStore(), 3, 'C-04').model)
    expect([zero.entry.inspection, zero.books]).toEqual(['noObservation', []])
    const waiting = shelfModel(detailOf(seedStore(), 1, 'A-01').model)
    expect([waiting.entry.inspection, waiting.books, waiting.observationStatus]).toEqual([
      'waiting',
      null,
      'notProduced',
    ])
  })

})

describe('소재불명 예상 위치', () => {
  const observedTier = (model: ReturnType<typeof shelfModel>) => {
    const tier = model.scene.tiers[1]
    if (tier.kind !== 'observed') throw new Error('가운데 단이 필요합니다')
    return tier
  }

  it.each([
    ['A-01', 332, '110.12 가0233', '110.13 가0234'],
    ['A-02', 330, '120.20 가0277', '120.21 가0278'],
  ])('회차 5의 %s 후보 도서 %i은 청구기호가 앞뒤인 정상 도서 사이에 자리가 있다', (code, bookId, before, after) => {
    const model = shelfModel(detailOf(seedStore(), 5, code).model)
    const [position, ...others] = model.expected

    expect(others).toEqual([])
    expect([position.candidate.book.bookId, position.previous!.book.callNumber, position.next!.book.callNumber]).toEqual([
      bookId,
      before,
      after,
    ])
    const { books, expected } = observedTier(model)
    const [slot] = expected
    const left = books.find((b) => b.observationId === position.previous!.observationId)!
    const right = books.find((b) => b.observationId === position.next!.observationId)!
    expect(slot.candidateId).toBe(position.candidate.candidateId)
    expect(slot.left).toBeGreaterThan(left.left)
    expect(slot.left).toBeLessThan(right.left)
  })

  it('예상 위치는 관측 도서, 건수, 후보 목록을 바꾸지 않는다', () => {
    const model = shelfModel(detailOf(seedStore(), 5, 'A-02').model)

    expect(observedTier(model).books.map((b) => b.observationId)).toEqual(model.books!.map((b) => b.observationId))
    expect(model.books!.map((b) => b.observation.detectedOrder)).toEqual(
      model.books!.map((b) => b.observation.detectedOrder).toSorted((a, b) => a - b),
    )
    expect(model.books!.some((b) => b.book?.bookId === 330)).toBe(false)
    // 식별 불가 1건은 서가에 놓지 않고 점검 관측으로는 센다.
    expect(model.entry.counts!.total).toBe(model.books!.length + 1)
    expect(model.missing).toHaveLength(1)
    expect(model.entry.missing).toEqual({ total: 1, closed: 0 })
  })

  it.each([
    [6, 'A-01', '종결(찾음)'],
    [6, 'A-02', '종결(해결)'],
    [6, 'A-03', '순서가 섞인 서가'],
    [121, 'C-01', '순서가 섞인 서가의 끝'],
  ])('회차 %i의 %s 후보(%s)는 목록에만 있다', (sessionId, code) => {
    const model = shelfModel(detailOf(seedStore(), sessionId, code).model)

    expect(model.missing).toHaveLength(1)
    expect(model.expected).toEqual([])
    expect(observedTier(model).expected).toEqual([])
  })

  it('시드 전체에서 예상 위치가 있는 후보는 회차 5의 두 건과 회차 123의 양끝 두 건이고, 앞선 후보의 ID는 그대로다', () => {
    const data = createSeedData()
    const store = seedStore(data)
    const located = data.sessions.flatMap((session) =>
      data.shelves
        .filter((s) => s.zone === session.zone && s.active)
        .flatMap(({ shelfCode }) => shelfModel(detailOf(store, session.id, shelfCode).model).expected)
        .map(({ candidate }) => candidate.candidateId),
    )
    expect(data.missingCandidates.map((c) => [c.id, c.sessionId, c.bookId])).toEqual([
      [1, 6, 255],
      [2, 6, 291],
      [3, 6, 327],
      [4, 121, 422],
      [5, 5, 330],
      [6, 5, 332],
      [7, 123, 370],
      [8, 123, 397],
      [9, 123, 398],
      [10, 123, 407],
      [11, 123, 413],
      [12, 123, 412],
    ])
    expect(located.toSorted((a, b) => a - b)).toEqual([5, 6, 7, 8])
  })

  it.each([
    ['첫 기준 도서 앞', '110.001 가0332', 0],
    ['마지막 기준 도서 뒤', '110.99 가0332', -1],
  ])('후보의 청구기호가 %s이면 그 끝에 자리를 두고 관측 도서는 그대로다', (label, callNumber, at) => {
    const original = shelfModel(detailOf(seedStore(), 5, 'A-01').model)
    const data = createSeedData()
    data.books.find((b) => b.id === 332)!.callNumber = callNumber
    const model = shelfModel(detailOf(seedStore(data), 5, 'A-01').model)
    const [position] = model.expected
    const { books, expected } = observedTier(model)

    expect([position.previous === null, position.next === null]).toEqual([at === 0, at === -1])
    const all = [...books, ...expected].sort((a, b) => a.left - b.left)
    expect(all.at(at)).toBe(expected[0])
    expect(model.scene.booksWidth).toBe(original.scene.booksWidth)
    expect(model.scene.booksWidth).toBeGreaterThan(all.at(-1)!.left + all.at(-1)!.width)
    expect(books.map((b) => b.observationId)).toEqual(observedTier(original).books.map((b) => b.observationId))
    expect([model.books!.length, model.entry.counts, model.entry.missing, label]).toEqual([
      original.books!.length,
      original.entry.counts,
      original.entry.missing,
      label,
    ])
  })

  it('순서가 어긋난 서가(C-01)는 후보의 청구기호가 모든 기준 도서보다 커도 자리를 두지 않는다', () => {
    const model = shelfModel(detailOf(seedStore(), 121, 'C-01').model)
    const numbers = model.books!.filter((b) => b.status === 'NORMAL').map((b) => parseCallNumber(b.book!.callNumber)!)
    const target = parseCallNumber(model.missing![0].book.callNumber)!

    expect(numbers.every((n) => compareCallNumbers(n, target) < 0)).toBe(true)
    expect(numbers.some((n, i) => i > 0 && compareCallNumbers(numbers[i - 1], n) > 0)).toBe(true)
    expect(model.expected).toEqual([])
  })

  it('정상이 아닌 관측과 알 수 없는 관측은 기준에서 뺀다', () => {
    const base = shelfModel(detailOf(seedStore(), 5, 'A-02').model).expected[0]
    const data = createSeedData()
    // 바로 앞의 기준 도서를 오배치로 바꾸면 그 앞의 정상 도서가 기준이 된다.
    data.observations.find((o) => o.id === base.previous!.observationId)!.analysisStatus = 'MISPLACED'
    const model = shelfModel(detailOf(seedStore(data), 5, 'A-02').model)

    expect(model.expected[0].previous!.book.callNumber).toBe('120.19 가0276')
    expect(model.expected[0].next!.observationId).toBe(base.next!.observationId)
  })

  it.each(['loading', 'error'] as const)('후보나 관측을 알 수 없으면(%s) 예상 위치가 없다', (status) => {
    expect(shelfModel(detailOf(seedStore(), 5, 'A-02', { missing: { status } }).model).expected).toEqual([])
    expect(shelfModel(detailOf(seedStore(), 5, 'A-02', { observations: { status } }).model).expected).toEqual([])
  })
})

describe('참고열람실 E-02의 예상 위치 확인용 시드', () => {
  const detail = () => shelfModel(detailOf(seedStore(), 123, 'E-02').model)

  it('양끝 두 권은 첫 정상 도서 앞과 마지막 정상 도서 뒤에 자리가 있다', () => {
    const model = detail()
    const tier = model.scene.tiers[1]
    if (tier.kind !== 'observed') throw new Error('가운데 단이 필요합니다')
    const all = [...tier.books, ...tier.expected].sort((a, b) => a.left - b.left)

    expect(model.expected.map((p) => [p.candidate.candidateId, p.previous === null, p.next === null])).toEqual([
      [7, true, false],
      [8, false, true],
    ])
    expect([all[0], all.at(-1)]).toEqual(tier.expected)
    expect(tier.books).toHaveLength(model.books!.length)
    expect(model.books!.filter((b) => b.status === 'NORMAL')).toHaveLength(12)
  })

  it('추정할 수 없는 세 권은 따로 담고, 찾은 후보는 어느 쪽에도 없다', () => {
    const model = detail()

    expect(model.unlocated!.map((c) => [c.candidateId, c.book.callNumber, c.expectedShelfCode, c.status])).toEqual([
      [10, '260.05 가0386', 'E-02', 'LOST_CANDIDATE'],
      [9, '참 260.5 가0398', 'E-02', 'PENDING'],
      [11, '260.8', 'E-02', 'PENDING'],
    ].sort((a, b) => model.missing!.findIndex((c) => c.candidateId === a[0]) - model.missing!.findIndex((c) => c.candidateId === b[0])))
    expect(model.missing).toHaveLength(6)
    expect(model.entry.missing).toEqual({ total: 5, closed: 1 })
    const shown = [...model.expected.map((p) => p.candidate), ...model.unlocated!].map((c) => c.candidateId)
    expect(shown).not.toContain(12)
    expect(new Set(shown).size).toBe(5)
  })
})

describe('예상 위치를 추정할 수 없는 소재불명 후보', () => {
  const unlocatedOf = (sessionId: number, code: string, overrides: Parameters<typeof detailOf>[3] = {}) =>
    shelfModel(detailOf(seedStore(), sessionId, code, overrides).model).unlocated?.map((c) => c.candidateId) ?? null

  it.each<[string, number, string, number[]]>([
    ['모두 추정할 수 없음(순서가 섞인 끝)', 121, 'C-01', [4]],
    ['모두 추정할 수 없음(순서가 섞인 서가)', 6, 'A-03', [3]],
    ['모두 추정 가능', 5, 'A-01', []],
    ['찾은 후보뿐', 6, 'A-01', []],
    ['종결한 후보뿐', 6, 'A-02', []],
    ['후보 없음', 120, 'B-01', []],
  ])('%s: 회차 %i의 %s', (_label, sessionId, code, ids) => {
    expect(unlocatedOf(sessionId, code)).toEqual(ids)
  })

  it('시드의 모든 서가에서 종결되지 않은 후보는 예상 위치와 확인 불가 가운데 하나에만 있다', () => {
    const data = createSeedData()
    const store = seedStore(data)
    for (const session of data.sessions.filter((s) => s.status === 'COMPLETED')) {
      for (const { shelfCode } of data.shelves.filter((s) => s.zone === session.zone && s.active)) {
        const { missing, expected, unlocated } = shelfModel(detailOf(store, session.id, shelfCode).model)
        const open = missing!.filter((c) => c.status !== 'FOUND' && c.status !== 'RESOLVED').map((c) => c.candidateId)
        const shown = [...expected.map((p) => p.candidate), ...unlocated!].map((c) => c.candidateId)
        expect(shown.toSorted((a, b) => a - b)).toEqual(open.toSorted((a, b) => a - b))
      }
    }
  })

  it.each(['loading', 'error'] as const)('후보나 관측 목록이 %s이면 확인 불가로 판정하지 않는다', (status) => {
    expect(unlocatedOf(121, 'C-01', { missing: { status } })).toBeNull()
    expect(unlocatedOf(121, 'C-01', { observations: { status } })).toBeNull()
  })

  it.each(['loading', 'error'] as const)('검토 결과가 %s이라 모르는 관측이 있으면 판정하지 않는다', (status) => {
    const model = shelfModel(detailOf(seedStore(), 123, 'E-02', { reviews: { status } }).model)

    expect(model.books!.some((b) => b.status === 'UNCONFIRMED')).toBe(true)
    expect(model.unlocated).toBeNull()
  })

  it('관측이 0건인 서가의 후보는 기준 도서가 없어 확인 불가다', () => {
    const missing = ready(seedStore().getMissingCandidates(121).content)
    const observations = ready({ ...seedStore().getShelfObservations(121, 9), observations: [] })
    expect(unlocatedOf(121, 'C-01', { missing, observations })).toEqual([4])
  })
})

describe('서가의 탐색 순서', () => {
  const orderOf = (sessionId: number, code: string) => {
    const model = shelfModel(detailOf(seedStore(), sessionId, code).model)
    const order = browseOrder(model.scene)
    return {
      model,
      candidates: order.flatMap((t, index) => (t.kind === 'expected' ? [[index, t.id]] : [])),
      observed: order.flatMap((t) => (t.kind === 'book' ? [t.id] : [])),
      length: order.length,
    }
  }

  it.each<[number, string, [number, number][]]>([
    [123, 'E-02', [[0, 7], [13, 8]]], // 양끝. 추정 불가 세 권(9~11)과 찾은 후보(12)는 없다.
    [5, 'A-01', [[13, 6]]], // 관측 도서 사이
    [121, 'C-01', []], // 추정 불가
    [6, 'A-01', []], // 찾은 후보
    [120, 'B-01', []], // 후보 없음
  ])('회차 %i의 %s: 관측 도서는 그대로이고 점선 자리만 더해진다', (sessionId, code, candidates) => {
    const result = orderOf(sessionId, code)

    expect(result.candidates).toEqual(candidates)
    expect(result.observed).toEqual(result.model.books!.map((b) => b.observationId))
    expect(result.length).toBe(result.model.books!.length + candidates.length)
    // 관측 건수는 탐색 대상과 별개다. 점선 자리를 더하지 않고, 서가에 없는 식별 불가 관측은 센다.
    const unidentified = hiddenOf(seedStore(), sessionId, result.model.entry.shelfId).filter((v) => v === 'UNIDENTIFIED')
    expect(result.model.entry.counts!.total).toBe(result.model.books!.length + unidentified.length)
  })
})

describe('서가를 보여 줄 수 없는 경우', () => {
  const { map } = detailOf(seedStore(), 5, 'A-02')
  const sources: ShelfDetailSources = {
    observations: NOT_PRODUCED,
    reviews: ready([]),
    finalized: true,
    missing: NOT_PRODUCED,
    disposal: NOT_PRODUCED,
    analysisStatus: 'ready',
  }

  it('서가 목록을 받기 전에는 그 상태다', () => {
    expect(buildShelfDetail(null, 'error', 1, sources)).toEqual({ kind: 'pending', status: 'error' })
  })

  it('배치도에 없는 서가는, 분석 결과를 모르는 동안에는 없다고 하지 않는다', () => {
    expect(buildShelfDetail(map, 'loading', 99_999, sources)).toEqual({ kind: 'shelfNotFound' })
    expect(buildShelfDetail(map, 'loading', 99_999, { ...sources, analysisStatus: 'loading' })).toEqual({
      kind: 'pending',
      status: 'loading',
    })
  })

  it('관측 조회에서 회차가 없다는 응답을 받아도 보여 주지 않는다', () => {
    expect(detailOf(seedStore(), 5, 'A-02', { observations: { status: 'sessionMissing' } }).model).toEqual({
      kind: 'sessionMissing',
    })
  })
})

describe('모니터 서가 예상 위치', () => {
  it('같은 서가의 단일 순서 오류만 안내하며 다른 서가와 불확실한 배치는 제외한다', () => {
    const data = createSeedData()
    addMonitorDemo(data)
    const sessionId = data.sessions.at(-1)!.id
    const { model, shelfId } = detailOf(seedStore(data), sessionId, 'E-01', { decisions: ready([]) })
    const books = shelfModel(model).books!
    const first = books[0].observationId
    expect(suggestedPosition(books, shelfId, first)).toBe(7)
    expect(suggestedPosition(books, shelfId + 1, first)).toBeNull()
    expect(suggestedPosition(books, shelfId, books[2].observationId)).toBeNull()
    expect(suggestedPosition([books[0], books[2], books[1]], shelfId, first)).toBeNull()
    expect(suggestedPosition([books[0], { ...books[1], status: 'REVIEW_REQUIRED' }], shelfId, first)).toBeNull()
  })
})
