import { describe, expect, it } from 'vitest'
import { collectFindings } from '@/mocks/scan/finalize'
import { createSeedData } from '@/mocks/scan/seed'
import { createScanStore, type ScanStore } from '@/mocks/scan/store'
import type { MockData } from '@/mocks/scan/types'
import type { EvaluationSummary } from '@/types/scan/evaluation'
import { NOT_PRODUCED, buildShelfMapModel, type Source } from '../shelfMapModel'
import {
  bookAppearance,
  buildShelfDetail,
  type ShelfBook,
  type ShelfDetailModel,
  type ShelfDetailSources,
} from './shelfDetailModel'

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
  const map = buildShelfMapModel({ shelves, analysis, reviews, finalized, missing, disposal, evaluation })
  const target = analysis.data.shelves.find((s) => s.shelfId === shelfId)
  const observations =
    target?.scanStatus === 'RESULT_RECEIVED' ? ready(store.getShelfObservations(sessionId, shelfId)) : NOT_PRODUCED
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
  const first = createScanStore(createSeedData(), { now: () => NOW })
  first.finalizeSession(sessionId)
  const data = first.snapshot()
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

describe('시드 전체의 정합성', () => {
  it('모든 회차의 모든 서가에서 상세의 도서와 후보가 배치도의 서가별 집계와 같다', () => {
    const store = seedStore()
    const data = createSeedData()
    let checked = 0
    for (const session of data.sessions) {
      const flagged = new Set<number>()
      for (const { shelfCode } of data.shelves.filter((s) => s.zone === session.zone && s.active)) {
        const { model, map, shelfId } = detailOf(store, session.id, shelfCode)
        const { entry, books, unshown, scene, missing, disposal } = shelfModel(model)
        expect(map.kind === 'map' && entry).toEqual(map.kind === 'map' && map.entries.find((e) => e.shelfId === shelfId))

        if (entry.counts) {
          const count = (status: string) => books!.filter((b) => b.status === status).length
          const hidden = (status: string) => unshown!.filter((o) => o.review.finalStatus === status).length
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
          checked += 1
        } else expect([books, unshown]).toEqual([null, null])

        // 가운데 단은 놓는 관측 도서와 하나씩 대응한다.
        expect(scene.tiers[1].books.map((b) => 'observationId' in b && b.observationId)).toEqual(
          (books ?? []).map((b) => b.observationId),
        )
        expect(missing?.length ?? null).toBe(entry.missing?.total ?? null)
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
    const { books, unshown, missing, disposal } = shelfModel(detailOf(seedStore(), 5, 'A-02').model)

    expect(new Set(books!.map((b) => b.appearance.fill))).toEqual(new Set(['plain', 'misplaced', 'disposal']))
    // 식별 불가 관측은 내부 검토 결과로만 남는다.
    expect(unshown!.map((o) => [o.observation.detectedLabelRaw, o.review.finalStatus])).toEqual([
      ['005.74 김99ㄷ', 'UNIDENTIFIED'],
    ])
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

  it('라벨 원문은 확인용 미식별 관측 한 건에만 있다', () => {
    const labeled = createSeedData().observations.filter((o) => o.detectedLabelRaw !== null)
    expect(labeled.map((o) => [o.sessionId, o.statusReason, o.bookId])).toEqual([[5, 'NO_MATCH', null]])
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
  ])('관측 %i(%s)은 서가에 놓지 않고 내부 검토 결과로만 남긴다', (observationId, finalStatus) => {
    const store = seedStore()
    const model = shelfModel(detailOf(store, 3, shelfCodeOf(store, observationId)).model)

    const hidden = model.unshown!.find((o) => o.observationId === observationId)!
    expect([hidden.review.finalStatus, hidden.observation.analysisStatus]).toEqual([finalStatus, 'REVIEW_REQUIRED'])
    expect(bookOf(model.books, observationId)).toBeUndefined()
    expect(model.scene.tiers[1].books).toHaveLength(model.books!.length)
    expect(model.entry.markers).not.toContain('normal')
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
    expect(excluded.unshown!.find((o) => o.observationId === 188)!.observation.bookId).toBe(135)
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

  it('위치 값이 없는 서가는 순서로, 있는 서가는 위치로 놓는다', () => {
    const placementOf = (sessionId: number, code: string) => {
      const tier = shelfModel(detailOf(seedStore(), sessionId, code).model).scene.tiers[1]
      return tier.kind === 'observed' ? tier.placement : null
    }
    expect([placementOf(3, 'C-03'), placementOf(5, 'A-02')]).toEqual(['order', 'position'])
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
