import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import { SEED_SESSION_IDS, createSeedData } from '@/mocks/scan/seed'
import { createScanStore } from '@/mocks/scan/store'
import type { AnalysisCounts, ObservationItem, ScanAnalysisResponse, ShelfObservationsResponse } from '@/types/scan/analysis'
import type { EvaluationSummary, ShelfCandidatesResponse } from '@/types/scan/evaluation'
import type { MissingCandidateResponse, MissingCandidateStatus } from '@/types/scan/missingCandidate'
import type { ReviewFinalStatus, ReviewItem } from '@/types/scan/review'
import type { ShelfResponse } from '@/types/scan/shelf'
import {
  NOT_PRODUCED,
  buildShelfMapModel,
  toSource,
  type ReadySource,
  type ShelfMapSources,
  type Source,
} from './shelfMapModel'
import { finalizableSeed, relocateAll } from '@/test/relocate'

const ready = <T,>(data: T, stale = false): ReadySource<T> => ({ status: 'ready', data, stale })

const shelf = (id: number, overrides: Partial<ShelfResponse> = {}) =>
  ({ id, shelfCode: `S-${id}`, mapX: 10 * id, mapY: 10, active: true, ...overrides }) as ShelfResponse

const counts = (normal: number, misplaced = 0, reviewRequired = 0): AnalysisCounts => ({
  total: normal + misplaced + reviewRequired,
  normal,
  misplaced,
  reviewRequired,
})

type Target = [shelfId: number, counts: AnalysisCounts, scanStatus?: 'WAITING']
const analysisOf = (...targets: Target[]) =>
  ({
    shelves: targets.map(([shelfId, c, scanStatus]) => ({
      shelfId,
      shelfCode: `S-${shelfId}`,
      scanStatus: scanStatus ?? 'RESULT_RECEIVED',
      counts: c,
    })),
  }) as ScanAnalysisResponse

/** 서가의 검토 대상. null은 아직 검토하지 않은 관측이다. */
const reviewsOf = (shelfId: number, ...results: (ReviewFinalStatus | null)[]) =>
  results.map(
    (finalStatus, index) =>
      ({
        observationId: shelfId * 100 + index,
        shelfId,
        review: finalStatus && { finalStatus },
      }) as ReviewItem,
  )

const candidates = (...items: [expectedShelfId: number | null, status?: MissingCandidateStatus][]) =>
  items.map(([expectedShelfId, status = 'PENDING']) => ({ expectedShelfId, status }) as MissingCandidateResponse)

/** 서가별 후보. 도서 ID는 서가마다 서로 다르게 만들어 아래의 관측 도서와 겹치지 않는다. */
const byShelf = (...groups: [shelfId: number | null, count: number][]) =>
  ({
    totalCandidates: groups.reduce((sum, [, count]) => sum + count, 0),
    shelves: groups.map(([shelfId, candidateCount], index) => ({
      shelf: shelfId === null ? null : { shelfId },
      candidateCount,
      books: Array.from({ length: candidateCount }, (_, book) => ({ bookId: 9000 + index * 100 + book })),
    })),
  }) as ShelfCandidatesResponse

const summary = (total: number, notEvaluable = 0): EvaluationSummary => ({
  total,
  disposalReview: 0,
  keep: total - notEvaluable,
  notEvaluable,
})

/** 후보 목록과 같은 시점의 평가 현황: 폐기 검토 수가 후보 수와 같고 평가 불가가 없다. */
const summaryFor = (disposal: ShelfMapSources['disposal'] | undefined): EvaluationSummary => {
  const candidates = disposal?.status === 'ready' ? disposal.data.totalCandidates : 0
  const total = Math.max(3, candidates)
  return { total, disposalReview: candidates, keep: total - candidates, notEvaluable: 0 }
}

/** 서가 1: 관측 3건 모두 정상, 후보 없음, 평가 불가 없음 */
const clean = (overrides: Partial<ShelfMapSources> = {}): ShelfMapSources => ({
  shelves: ready([shelf(1)]),
  analysis: ready(analysisOf([1, counts(3)])),
  reviews: ready([]),
  finalized: true,
  missing: ready(candidates()),
  disposal: ready(byShelf()),
  evaluation: ready(summaryFor(overrides.disposal)),
  observations: new Map(),
  ...overrides,
})

function mapOf(sources: ShelfMapSources) {
  const model = buildShelfMapModel(sources)
  if (model.kind !== 'map') throw new Error('배치도 모델이 필요합니다')
  return { ...model, entry: (id: number) => model.entries.find((e) => e.shelfId === id)! }
}

describe('정상 마커', () => {
  const failed = { status: 'error' } as const
  const loading = { status: 'loading' } as const
  /** 확정 전 회차: 후보와 평가를 산출하지 않았다. */
  const beforeFinalize = { finalized: false, missing: NOT_PRODUCED, disposal: NOT_PRODUCED, evaluation: NOT_PRODUCED }

  it('정상으로 판정한 관측이 있고 확인한 이상이 없으면 표시한다', () => {
    expect(mapOf(clean()).entry(1).markers).toEqual(['normal'])
  })

  it.each<[string, Partial<ShelfMapSources>, string[]]>([
    ['오배치', { analysis: ready(analysisOf([1, counts(2, 1)])) }, ['misplaced']],
    [
      '검토 필요',
      { ...beforeFinalize, analysis: ready(analysisOf([1, counts(2, 0, 1)])), reviews: ready(reviewsOf(1, null)) },
      ['reviewRequired'],
    ],
    ['소재불명 후보', { missing: ready(candidates([1])) }, ['missing']],
    ['폐기 검토 후보', { disposal: ready(byShelf([1, 1])) }, ['disposal']],
    [
      '오배치와 폐기 검토',
      { analysis: ready(analysisOf([1, counts(2, 1)])), disposal: ready(byShelf([1, 1])) },
      ['misplaced', 'disposal'],
    ],
    [
      '여러 이상',
      {
        analysis: ready(analysisOf([1, counts(1, 1, 1)])),
        reviews: ready(reviewsOf(1, null)),
        finalized: false,
        missing: ready(candidates([1])),
        disposal: ready(byShelf([1, 1])),
      },
      ['misplaced', 'reviewRequired', 'missing', 'disposal'],
    ],
  ])('정상 관측이 있어도 %s이 있으면 이상 표시만 붙인다', (_label, overrides, markers) => {
    const entry = mapOf(clean(overrides)).entry(1)
    expect(entry.markers).toEqual(markers)
    // 표시와 별개로 정상 관측 건수는 그대로 센다.
    expect(entry.counts!.normal).toBeGreaterThan(0)
  })

  it('조치를 마친(종결한) 소재불명 후보는 이상으로 표시하지 않고 완료 권수로 센다', () => {
    const entry = mapOf(clean({ missing: ready(candidates([1, 'RESOLVED'])) })).entry(1)
    expect([entry.markers, entry.missing]).toEqual([['normal'], { total: 0, closed: 1 }])
  })

  it.each<[string, Partial<ShelfMapSources>]>([
    ['소재불명 후보를 처음 조회하는 중', { missing: loading }],
    ['소재불명 후보의 첫 조회 실패', { missing: failed }],
    ['폐기 후보를 처음 조회하는 중', { disposal: loading }],
    ['폐기 후보의 첫 조회 실패', { disposal: failed }],
    ['평가 현황을 처음 조회하는 중', { evaluation: loading }],
    ['평가 현황의 첫 조회 실패', { evaluation: failed }],
    [
      '검토 대상의 결과를 모름',
      { analysis: ready(analysisOf([1, counts(2, 0, 1)])), reviews: failed },
    ],
  ])('%s이면 이상이 없다고 하지 않는다', (_label, overrides) => {
    expect(mapOf(clean(overrides)).entry(1).markers).toEqual([])
  })

  it.each<[string, Partial<ShelfMapSources>]>([
    ['확정 전 회차의 후보 미산출', beforeFinalize],
    ['가치평가 결과 없음(미산출)', { evaluation: ready(summary(0)) }],
    ['전체 평가 불가(미산출)', { evaluation: ready(summary(3, 3)) }],
    ['일부 평가 불가이고 후보 없음', { evaluation: ready(summary(3, 1)) }],
    ['서가 목록 재조회 실패', { shelves: ready([shelf(1)], true) }],
    ['분석 재조회 실패', { analysis: ready(analysisOf([1, counts(3)]), true) }],
    ['소재불명 후보 재조회 실패', { missing: ready(candidates(), true) }],
    ['폐기 후보 재조회 실패', { disposal: ready(byShelf(), true) }],
    ['평가 현황 재조회 실패', { evaluation: ready(summary(3), true) }],
    ['검토 대상이 없는 서가의 검토 조회 실패', { reviews: failed }],
    [
      '식별 불가·제외만 함께 있음',
      { analysis: ready(analysisOf([1, counts(2, 0, 2)])), reviews: ready(reviewsOf(1, 'UNIDENTIFIED', 'EXCLUDED')) },
    ],
  ])('%s은 정상 표시를 막지 않는다', (_label, overrides) => {
    expect(mapOf(clean(overrides)).entry(1).markers).toEqual(['normal'])
  })

  it('재조회에 실패해도 받아 둔 이상 표시를 유지하고 정상을 새로 붙이지 않는다', () => {
    const stale = { missing: ready(candidates([1]), true), disposal: ready(byShelf([1, 1]), true) }
    expect(mapOf(clean(stale)).entry(1).markers).toEqual(['missing', 'disposal'])
  })

  it.each<[string, Partial<ShelfMapSources>]>([
    ['관측 0건', { analysis: ready(analysisOf([1, counts(0)])) }],
    ['수신 대기', { analysis: ready(analysisOf([1, counts(0), 'WAITING'])) }],
    ['점검 대상 아님', { analysis: ready(analysisOf()) }],
    ['분석 첫 조회 중', { analysis: loading }],
    ['분석 첫 조회 실패', { analysis: failed }],
    ['기준 회차 없음', { analysis: NOT_PRODUCED, reviews: NOT_PRODUCED }],
    ['오배치만 있음', { analysis: ready(analysisOf([1, counts(0, 2)])) }],
    ['검토 필요만 있음', { analysis: ready(analysisOf([1, counts(0, 0, 1)])), reviews: ready(reviewsOf(1, null)), finalized: false }],
  ])('%s이면 표시하지 않는다', (_label, overrides) => {
    expect(mapOf(clean(overrides)).entry(1).markers).not.toContain('normal')
  })

  it('분석의 첫 조회 실패에는 표시하지 않고, 받은 뒤의 재조회 실패에는 유지한다', async () => {
    let failing = true
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const observer = new QueryObserver(client, {
      queryKey: ['analysis'],
      queryFn: () => {
        if (failing) throw new Error('실패')
        return analysisOf([1, counts(2)])
      },
    })
    const unsubscribe = observer.subscribe(() => {})
    const markersNow = () => mapOf(clean({ analysis: toSource(observer.getCurrentResult()) })).entry(1).markers

    await observer.refetch()
    expect(markersNow()).toEqual([])

    failing = false
    await observer.refetch()
    expect(markersNow()).toEqual(['normal'])

    failing = true
    await observer.refetch()
    expect(observer.getCurrentResult().isRefetchError).toBe(true)
    expect(markersNow()).toEqual(['normal'])

    unsubscribe()
    client.clear()
  })
})

describe('분류별 독립 집계', () => {
  const sources = (overrides: Partial<ShelfMapSources> = {}) =>
    clean({
      analysis: ready(analysisOf([1, counts(1, 1, 1)])),
      reviews: ready(reviewsOf(1, 'UNIDENTIFIED')),
      missing: ready(candidates([1], [1, 'FOUND'], [1, 'RESOLVED'], [1, 'LOST_CANDIDATE'])),
      disposal: ready(byShelf([1, 2])),
      ...overrides,
    })

  it('여러 분류를 함께 표시하고, 찾음·종결 후보를 따로 센다', () => {
    const entry = mapOf(sources()).entry(1)
    expect(entry.markers).toEqual(['misplaced', 'missing', 'disposal'])
    expect([entry.missing, entry.disposal]).toEqual([{ total: 2, closed: 2 }, 2])
  })

  it.each<[keyof ShelfMapSources, string[]]>([
    ['analysis', ['missing', 'disposal']],
    ['reviews', ['misplaced', 'missing', 'disposal']],
    ['missing', ['misplaced', 'disposal']],
    ['disposal', ['misplaced', 'missing']],
    ['evaluation', ['misplaced', 'missing', 'disposal']],
  ])('%s 조회에 실패해도 다른 분류는 표시한다', (failing, markers) => {
    expect(mapOf(sources({ [failing]: { status: 'error' } })).entry(1).markers).toEqual(markers)
  })

  it('폐기 검토 후보는 대상이 아닌 서가와 관측 0건 서가에도 표시한다', () => {
    const model = mapOf(
      clean({
        shelves: ready([shelf(1), shelf(2), shelf(3, { active: false })]),
        analysis: ready(analysisOf([1, counts(0)])),
        disposal: ready(byShelf([1, 1], [2, 2], [3, 3])),
      }),
    )
    expect(model.entries.map((e) => [e.shelfId, e.inspection, e.disposal, e.markers])).toEqual([
      [1, 'noObservation', 1, ['disposal']],
      [2, 'notTargeted', 2, ['disposal']],
      [3, 'notTargeted', 3, ['disposal']],
    ])
  })

  it('알 수 없는 후보 수는 0이 아니라 null이다', () => {
    const review = mapOf(clean({ missing: NOT_PRODUCED, disposal: NOT_PRODUCED, evaluation: NOT_PRODUCED }))
    expect([review.entry(1).missing, review.entry(1).disposal, review.evaluation]).toEqual([null, null, 'notProduced'])
    expect(review.offMap).toEqual({ missing: null, disposal: null })

    for (const [evaluation, state] of [
      [summary(0), 'none'],
      [summary(3, 3), 'allNotEvaluable'],
    ] as const) {
      const model = mapOf(clean({ evaluation: ready(evaluation) }))
      expect([model.evaluation, model.entry(1).disposal]).toEqual([state, null])
    }
    expect(mapOf(clean({ evaluation: ready(summary(3, 1)) })).entry(1).disposal).toBe(0)
  })
})

describe('검토 결과를 겹친 상태', () => {
  /** 서가 1: 자동 정상 1, 오배치 1, 검토 대상 4 */
  const reviewed = (results: (ReviewFinalStatus | null)[], overrides: Partial<ShelfMapSources> = {}) =>
    mapOf(
      clean({
        analysis: ready(analysisOf([1, counts(1, 1, results.length)])),
        reviews: ready(reviewsOf(1, ...results)),
        ...overrides,
      }),
    ).entry(1)
  /** 서가 1: 자동 정상 2 + 검토 대상 */
  const normalAnd = (results: (ReviewFinalStatus | null)[], overrides: Partial<ShelfMapSources> = {}) =>
    mapOf(
      clean({
        analysis: ready(analysisOf([1, counts(2, 0, results.length)])),
        reviews: ready(reviewsOf(1, ...results)),
        ...overrides,
      }),
    ).entry(1)

  it('확정한 상태로 세고, 검토를 마친 관측은 검토 필요로 세지 않는다', () => {
    const entry = reviewed(['NORMAL', 'MISPLACED', 'UNIDENTIFIED', 'EXCLUDED'])

    expect(entry.counts).toEqual({
      total: 5,
      normal: 2,
      misplaced: 2,
      reviewRequired: 0,
      unidentified: 1,
      unconfirmed: 0,
      excluded: 1,
    })
    expect(entry.markers).toEqual(['misplaced'])
  })

  it('확정 전의 미검토 관측만 검토 필요다', () => {
    const entry = reviewed(['NORMAL', null], { finalized: false })

    expect(entry.counts).toMatchObject({ normal: 2, reviewRequired: 1, unconfirmed: 0 })
    expect(entry.markers).toEqual(['misplaced', 'reviewRequired'])
  })

  it('검토로 모두 정상이 되거나 남은 관측이 모두 정상이면 정상이다', () => {
    expect(normalAnd(['NORMAL']).markers).toEqual(['normal'])
    expect(normalAnd(['EXCLUDED']).markers).toEqual(['normal'])
  })

  /** 서가 1: 자동 정상 없이 검토 대상만 */
  const reviewOnly = (results: (ReviewFinalStatus | null)[], overrides: Partial<ShelfMapSources> = {}) =>
    mapOf(
      clean({
        analysis: ready(analysisOf([1, counts(0, 0, results.length)])),
        reviews: ready(reviewsOf(1, ...results)),
        ...overrides,
      }),
    ).entry(1)

  it('사서가 정상으로 확정한 관측만 있어도 정상이고, 검토 재조회에 실패해도 받아 둔 확정은 유지한다', () => {
    expect(reviewOnly(['NORMAL']).markers).toEqual(['normal'])
    expect(reviewOnly(['NORMAL'], { reviews: ready(reviewsOf(1, 'NORMAL'), true) }).markers).toEqual(['normal'])
  })

  it.each<[string, (ReviewFinalStatus | null)[], Partial<ShelfMapSources>]>([
    ['식별 불가만 있으면', ['UNIDENTIFIED'], {}],
    ['제외만 있으면', ['EXCLUDED'], {}],
    ['검토 전이면', [null], { finalized: false }],
    ['확정 회차인데 검토 기록이 없으면', [null], {}],
    ['검토 결과를 처음 불러오는 중이면', ['NORMAL'], { reviews: { status: 'loading' } }],
    ['검토 결과의 첫 조회에 실패했으면', ['NORMAL'], { reviews: { status: 'error' } }],
  ])('%s 정상으로 세지 않는다', (_label, results, overrides) => {
    expect(reviewOnly(results, overrides).markers).not.toContain('normal')
  })

  it.each<[string, Partial<ShelfMapSources>, number]>([
    ['조회 실패', { reviews: { status: 'error' } }, 2],
    ['확정 회차의 미검토 항목', { reviews: ready(reviewsOf(1, null, null)) }, 2],
    ['일부 항목 누락', { reviews: ready(reviewsOf(1, 'UNIDENTIFIED')) }, 1],
    ['분석보다 많은 항목', { reviews: ready(reviewsOf(1, 'NORMAL', 'NORMAL', 'NORMAL')) }, 2],
  ])('%s은 검토 필요나 식별 불가가 아니라 미확인이다', (_label, overrides, unconfirmed) => {
    const entry = reviewed([null, null], overrides)

    expect(entry.counts).toMatchObject({ normal: 1, misplaced: 1, reviewRequired: 0, unconfirmed })
    expect(entry.counts!.unidentified).toBe(unconfirmed === 1 ? 1 : 0)
    expect(entry.markers).toEqual(['misplaced'])
  })

  it('모두 제외한 서가는 건수가 0이고 정상이 아니다', () => {
    const entry = mapOf(
      clean({ analysis: ready(analysisOf([1, counts(0, 0, 1)])), reviews: ready(reviewsOf(1, 'EXCLUDED')) }),
    ).entry(1)
    expect([entry.counts?.total, entry.counts?.excluded, entry.markers]).toEqual([0, 1, []])
  })

  it('검토 대상이 없는 서가는 검토 결과 조회에 실패해도 정상이다', () => {
    expect(mapOf(clean({ reviews: { status: 'error' } })).entry(1).markers).toEqual(['normal'])
  })

  it('검토 조회에서 회차가 없다는 응답을 받으면 배치도 전체가 무효다', () => {
    expect(buildShelfMapModel(clean({ reviews: { status: 'sessionMissing' } }))).toEqual({ kind: 'sessionMissing' })
  })

  it.each(['loading', 'error'] as const)('평가 현황이 %s이면 후보가 없는 서가를 0권으로 두지 않는다', (status) => {
    const model = mapOf(
      clean({ shelves: ready([shelf(1), shelf(2)]), disposal: ready(byShelf([2, 1])), evaluation: { status } }),
    )
    expect([model.entry(1).disposal, model.entry(2).disposal]).toEqual([null, 1])
  })
})

describe('지도에 담는 서가', () => {
  it('좌표가 모두 있는 서가만 지도에 놓고, 서가 조회에 없는 대상 서가도 빠뜨리지 않는다', () => {
    const model = mapOf(
      clean({
        shelves: ready([shelf(1), shelf(2, { mapX: null }), shelf(3, { mapY: null }), shelf(4, { mapX: 0, mapY: 0 })]),
        analysis: ready(analysisOf([1, counts(1)], [9, counts(0, 1)])),
      }),
    )
    expect(model.entries.map((e) => [e.shelfId, e.placed])).toEqual([
      [1, true],
      [2, false],
      [3, false],
      [4, true],
      [9, false],
    ])
    expect(model.entry(9)).toMatchObject({ shelf: null, shelfCode: 'S-9', markers: ['misplaced'] })
  })

  it('사용하지 않는 서가는 점검 대상이거나 후보가 있을 때만 담는다', () => {
    const inactive = (id: number) => shelf(id, { active: false })
    const model = mapOf(
      clean({
        shelves: ready([inactive(1), inactive(2), inactive(3), inactive(4)]),
        analysis: ready(analysisOf([1, counts(1)])),
        missing: ready(candidates([2])),
        disposal: ready(byShelf([3, 1])),
      }),
    )
    expect(model.entries.map((e) => e.shelfId)).toEqual([1, 2, 3])
  })

  it('어느 서가에도 담지 못한 후보를 다른 서가와 서가 미지정으로 센다', () => {
    const model = mapOf(
      clean({ missing: ready(candidates([1], [50], [null])), disposal: ready(byShelf([1, 1], [50, 2], [null, 4])) }),
    )
    expect(model.offMap).toEqual({
      missing: { outside: 1, unassigned: 1 },
      disposal: { outside: 2, unassigned: 4 },
    })
  })

  it('기준 회차가 없으면 서가만 담는다', () => {
    const none = NOT_PRODUCED
    const model = mapOf({
      shelves: ready([shelf(1)]),
      analysis: none,
      reviews: none,
      finalized: false,
      missing: none,
      disposal: none,
      evaluation: none,
      observations: new Map(),
    })
    expect(model.entry(1)).toMatchObject({ inspection: 'noSession', counts: null, markers: [] })
  })
})

describe('조회 상태', () => {
  const notFound = new ApiError(404, { code: ERROR_CODE.SCAN_SESSION_NOT_FOUND, message: '', errors: [] })

  it('회차가 없으면 캐시가 있어도 배치도 전체가 무효다', () => {
    const source = toSource({ data: summary(3), isError: true, error: notFound })
    expect(source).toEqual({ status: 'sessionMissing' })
    const model = buildShelfMapModel(clean({ evaluation: source as Source<EvaluationSummary> }))
    expect(model).toEqual({ kind: 'sessionMissing' })
  })

  it('받은 값이 있으면 재조회에 실패해도 유지하고 오래된 값으로 표시한다', () => {
    const error = new Error('실패')
    expect(toSource({ data: 1, isError: true, error })).toEqual({ status: 'ready', data: 1, stale: true })
    expect(toSource({ data: undefined, isError: true, error })).toEqual({ status: 'error' })
    expect(toSource({ data: undefined, isError: false, error: null })).toEqual({ status: 'loading' })
  })
})

describe('서가 목록 재조회 실패', () => {
  it('배치와 다른 분류의 마커는 유지한다', () => {
    const model = mapOf(
      clean({
        shelves: ready([shelf(1)], true),
        analysis: ready(analysisOf([1, counts(1, 1, 1)])),
        reviews: ready(reviewsOf(1, null)),
        finalized: false,
        missing: ready(candidates([1])),
        disposal: ready(byShelf([1, 2])),
      }),
    )
    expect(model.entry(1)).toMatchObject({
      placed: true,
      inspection: 'observed',
      missing: { total: 1, closed: 0 },
      disposal: 2,
      markers: ['misplaced', 'reviewRequired', 'missing', 'disposal'],
    })
  })

  it('받아 둔 서가를 쓰는 동안 정상 마커도 다른 마커처럼 유지한다', async () => {
    let failing = false
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const observer = new QueryObserver(client, {
      queryKey: ['shelves'],
      queryFn: () => {
        if (failing) throw new Error('실패')
        return [shelf(1)]
      },
    })
    const unsubscribe = observer.subscribe(() => {})
    const entryNow = () => {
      const shelves = toSource(observer.getCurrentResult())
      if (shelves.status !== 'ready') throw new Error('서가를 받은 상태가 필요합니다')
      return mapOf(clean({ shelves })).entry(1)
    }

    await observer.refetch()
    expect(entryNow().markers).toEqual(['normal'])

    failing = true
    await observer.refetch()
    expect(observer.getCurrentResult().isRefetchError).toBe(true)
    expect(entryNow()).toMatchObject({ placed: true, inspection: 'observed', markers: ['normal'] })

    failing = false
    await observer.refetch()
    expect(entryNow().markers).toEqual(['normal'])

    unsubscribe()
    client.clear()
  })
})

describe('시드 데이터와의 정합성', () => {
  const { COMPLETED_LATEST, REVIEW_PARTIAL, REVIEW_COMPLETE } = SEED_SESSION_IDS

  function modelOf(sessionId: number, store = createScanStore(createSeedData())) {
    const session = store.getSession(sessionId)
    const analysis = store.getAnalysis(sessionId)
    const completed = session.status === 'COMPLETED'
    const missing = completed ? store.getMissingCandidates(sessionId, { size: 100 }) : undefined
    const disposal = completed ? store.getDisposalCandidatesByShelf(sessionId) : undefined
    const model = mapOf({
      shelves: ready(store.getShelves({ zone: session.zone!, includeInactive: true })),
      analysis: ready(analysis),
      reviews: ready(store.getReviews(sessionId, { size: 100 }).items.content),
      finalized: completed,
      missing: missing ? ready(missing.content) : NOT_PRODUCED,
      disposal: disposal ? ready(disposal) : NOT_PRODUCED,
      evaluation: completed ? ready(store.getDisposalCandidates(sessionId).summary) : NOT_PRODUCED,
      observations: new Map(
        analysis.shelves
          .filter((shelf) => shelf.scanStatus === 'RESULT_RECEIVED')
          .map((shelf) => [shelf.shelfId, ready(store.getShelfObservations(sessionId, shelf.shelfId))]),
      ),
    })
    return { model, analysis, missing, disposal }
  }

  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

  it.each([COMPLETED_LATEST, 6, 7, 100, 121])('회차 %i의 서가별 합계는 조회 응답의 전체 값과 같다', (sessionId) => {
    const { model, analysis, missing, disposal } = modelOf(sessionId)
    const { entries, offMap } = model

    // 확정한 회차의 관측은 서가별로 정상·오배치·식별 불가·제외 가운데 하나다.
    const total = (key: 'total' | 'normal' | 'misplaced' | 'reviewRequired' | 'unidentified' | 'unconfirmed' | 'excluded') =>
      sum(entries.map((e) => e.counts?.[key] ?? 0))
    expect(total('total') + total('excluded')).toBe(analysis.counts.total)
    expect(total('normal') + total('misplaced') + total('unidentified')).toBe(total('total'))
    expect(total('normal')).toBeGreaterThanOrEqual(analysis.counts.normal)
    expect(total('misplaced')).toBeGreaterThanOrEqual(analysis.counts.misplaced)
    expect([total('reviewRequired'), total('unconfirmed')]).toEqual([0, 0])
    // 배치도의 권수는 종결하지 않은 후보이고, 종결한 후보는 조치 완료로 따로 센다.
    const open = missing!.content.filter((c) => c.status !== 'FOUND' && c.status !== 'RESOLVED')
    expect(sum(entries.map((e) => e.missing!.total)) + offMap.missing!.outside + offMap.missing!.unassigned).toBe(
      open.length,
    )
    expect(sum(entries.map((e) => e.missing!.closed))).toBeLessThanOrEqual(missing!.totalElements - open.length)
    expect(sum(entries.map((e) => e.disposal ?? 0)) + offMap.disposal!.outside + offMap.disposal!.unassigned).toBe(
      disposal!.totalCandidates,
    )
  })

  it.each([COMPLETED_LATEST, 6, 7, 100, 121])('회차 %i의 정상 건수는 후보가 아닌 정상 도서의 수다', (sessionId) => {
    const store = createScanStore(createSeedData())
    const { model, disposal } = modelOf(sessionId, store)
    const candidates = new Set(disposal!.shelves.flatMap((group) => group.books.map((book) => book.bookId)))
    const reviews = store.getReviews(sessionId, { size: 100 }).items.content

    for (const entry of model.entries.filter((e) => e.counts)) {
      const expected = store.getShelfObservations(sessionId, entry.shelfId).observations.filter((o) => {
        const review = reviews.find((r) => r.observationId === o.observationId)?.review
        const status = o.analysisStatus === 'REVIEW_REQUIRED' ? review?.finalStatus : o.analysisStatus
        const bookId = o.analysisStatus === 'REVIEW_REQUIRED' ? review?.finalBook?.bookId : o.matchedBook?.bookId
        return status === 'NORMAL' && !candidates.has(bookId!)
      })
      expect([entry.shelfCode, entry.normal]).toEqual([entry.shelfCode, expected.length])
    }
  })

  it('위치를 등록하지 않은 대상 서가는 결과를 유지한 채 지도에서 제외한다', () => {
    const entry = modelOf(REVIEW_PARTIAL).model.entries.find((e) => e.shelfCode === 'B-04')!
    expect(entry).toMatchObject({ placed: false, inspection: 'observed', missing: null, disposal: null })
    expect(entry.counts?.total).toBeGreaterThan(0)
  })

  it('회차를 확정하면 소재불명 후보가 예상 서가에 나타난다', () => {
    const store = createScanStore(finalizableSeed(createSeedData()), { now: () => Date.parse('2026-11-26T03:00:00Z') })
    expect(modelOf(REVIEW_COMPLETE, store).model.entries.every((e) => e.missing === null)).toBe(true)
    relocateAll(store, REVIEW_COMPLETE)
    store.finalizeSession(REVIEW_COMPLETE)
    const { model } = modelOf(REVIEW_COMPLETE, store)
    expect(sum(model.entries.map((e) => e.missing!.total))).toBe(21)
    expect(model.evaluation).toBe('none')
  })
})

describe('서가 화면의 정상 건수', () => {
  type Status = ObservationItem['analysisStatus']
  const seen = (observationId: number, bookId: number | null, analysisStatus: Status = 'NORMAL') =>
    ({
      observationId,
      analysisStatus,
      bookId,
      matchedBook: bookId === null ? null : { bookId },
    }) as ObservationItem
  const observed = (shelfId: number, ...list: ObservationItem[]) =>
    [shelfId, ready({ observations: list } as ShelfObservationsResponse)] as const
  /** 서가별 후보 도서. 서가 null은 서가 미지정이다. */
  const candidatesOf = (...groups: [shelfId: number | null, ...bookIds: number[]][]) =>
    ready({
      totalCandidates: groups.reduce((sum, [, ...ids]) => sum + ids.length, 0),
      shelves: groups.map(([shelfId, ...ids]) => ({
        shelf: shelfId === null ? null : { shelfId },
        candidateCount: ids.length,
        books: ids.map((bookId) => ({ bookId })),
      })),
    } as ShelfCandidatesResponse)
  const reviewed = (observationId: number, finalStatus: ReviewFinalStatus, bookId: number | null = null) =>
    ({
      observationId,
      shelfId: 1,
      review: { finalStatus, finalBook: bookId === null ? null : { bookId } },
    }) as ReviewItem
  /** 서가 1에서 도서 11, 12를 정상으로 관측했다. */
  const two = (overrides: Partial<ShelfMapSources> = {}) =>
    clean({
      analysis: ready(analysisOf([1, counts(2)])),
      observations: new Map([observed(1, seen(1, 11), seen(2, 12))]),
      ...overrides,
    })
  const resultOf = (sources: ShelfMapSources, shelfId = 1) => {
    const entry = mapOf(sources).entry(shelfId)
    return { normal: entry.normal, judged: entry.counts!.normal, markers: entry.markers }
  }

  it('후보가 아닌 정상 도서만 있으면 판정 정상과 같고 정상으로 표시한다', () => {
    expect(resultOf(two({ disposal: candidatesOf([2, 99]) }))).toEqual({ normal: 2, judged: 2, markers: ['normal'] })
  })

  it('폐기 검토 후보인 정상 도서는 빼고, 판정 정상 건수는 그대로다', () => {
    expect(resultOf(two({ disposal: candidatesOf([1, 11]) }))).toEqual({ normal: 1, judged: 2, markers: ['disposal'] })
    expect(resultOf(two({ disposal: candidatesOf([1, 11, 12]) }))).toEqual({
      normal: 0,
      judged: 2,
      markers: ['disposal'],
    })
  })

  it('오배치인 후보와 이 서가에서 관측하지 않은 후보는 정상 건수에서 빼지 않는다', () => {
    const sources = clean({
      analysis: ready(analysisOf([1, counts(2, 1)])),
      observations: new Map([observed(1, seen(1, 11), seen(2, 12), seen(3, 13, 'MISPLACED'))]),
      disposal: candidatesOf([1, 13, 98, 99]),
    })
    expect(resultOf(sources)).toEqual({ normal: 2, judged: 2, markers: ['misplaced', 'disposal'] })
    expect(mapOf(sources).entry(1)).toMatchObject({ disposal: 3, counts: { misplaced: 1 }, movedCandidates: 0 })
  })

  it('사서가 확정한 관측은 확정한 도서로 비교하고, 식별 불가·제외는 세지 않는다', () => {
    const sources = (candidate: number) =>
      clean({
        analysis: ready(analysisOf([1, counts(0, 0, 3)])),
        reviews: ready([reviewed(1, 'NORMAL', 21), reviewed(2, 'UNIDENTIFIED'), reviewed(3, 'EXCLUDED')]),
        observations: new Map([
          observed(1, seen(1, 22, 'REVIEW_REQUIRED'), seen(2, null, 'REVIEW_REQUIRED'), seen(3, 23, 'REVIEW_REQUIRED')),
        ]),
        disposal: candidatesOf([1, candidate]),
      })
    expect(mapOf(sources(21)).entry(1).normal).toBe(0)
    // 자동 매칭 도서(22)나 제외한 관측의 도서(23)가 후보여도 확정한 도서(21)는 정상이다.
    expect(mapOf(sources(22)).entry(1).normal).toBe(1)
    expect(mapOf(sources(23)).entry(1).normal).toBe(1)
  })

  it('같은 도서를 두 번 관측하면 관측마다 판단하고, 옮겨 간 도서는 한 권으로 센다', () => {
    const sources = (...candidates: [number, number]) =>
      two({
        observations: new Map([observed(1, seen(1, 11), seen(2, 11))]),
        disposal: candidatesOf(candidates),
      })
    expect(mapOf(sources(1, 99)).entry(1).normal).toBe(2)
    expect(mapOf(sources(1, 11)).entry(1)).toMatchObject({ normal: 0, movedCandidates: 0 })
    expect(mapOf(sources(2, 11)).entry(1)).toMatchObject({ normal: 0, movedCandidates: 1 })
  })

  it.each<[string, number | null]>([
    ['다른 서가', 2],
    ['서가 미지정', null],
  ])('후보의 현재 서가가 %s면 관측한 서가에서도 빼고, 폐기 표시는 붙이지 않는다', (_label, current) => {
    const model = mapOf(two({ shelves: ready([shelf(1), shelf(2)]), disposal: candidatesOf([current, 11, 12]) }))
    expect(model.entry(1)).toMatchObject({ normal: 0, movedCandidates: 2, disposal: 0, markers: [] })
    if (current !== null) expect(model.entry(current)).toMatchObject({ disposal: 2, markers: ['disposal'] })
  })

  it.each<[string, Partial<ShelfMapSources>]>([
    ['후보가 없음', { disposal: candidatesOf() }],
    ['평가 결과 없음', { disposal: candidatesOf(), evaluation: ready(summary(0)) }],
    ['전체 평가 불가', { disposal: candidatesOf(), evaluation: ready(summary(2, 2)) }],
    ['확정 전', { finalized: false, disposal: NOT_PRODUCED, missing: NOT_PRODUCED, evaluation: NOT_PRODUCED }],
  ])('%s이면 관측 목록 없이 판정 정상 건수를 쓴다', (_label, overrides) => {
    const sources = two({ observations: new Map(), ...overrides })
    expect(resultOf(sources)).toEqual({ normal: 2, judged: 2, markers: ['normal'] })
  })

  it('회차 요약만으로도 이동한 후보·중복 관측과 사서가 확정한 도서를 구별한다', () => {
    const sources = clean({
      shelves: ready([shelf(1), shelf(2), shelf(3), shelf(4)]),
      analysis: ready(analysisOf([1, counts(2)], [2, counts(0, 1)], [3, counts(0, 0, 1)], [4, counts(0), 'WAITING'])),
      reviews: ready([{ ...reviewed(300, 'NORMAL', 31), shelfId: 3 }]),
      disposal: candidatesOf([2, 11, 31]),
      observationSummary: ready({
        1: { normalBookIds: [11, 11], exceptions: [] },
        2: { normalBookIds: [], exceptions: [{ observationId: 200, bookId: 21, analysisStatus: 'MISPLACED' }] },
        3: { normalBookIds: [], exceptions: [{ observationId: 300, bookId: null, analysisStatus: 'REVIEW_REQUIRED' }] },
      }),
    })
    const model = mapOf(sources)
    expect(model.entry(1)).toMatchObject({ normal: 0, movedCandidates: 1, disposal: 0 })
    expect(model.entry(2)).toMatchObject({ normal: 0, disposal: 2 })
    expect(model.entry(3)).toMatchObject({ normal: 0, movedCandidates: 1 })
    expect(model.entry(4)).toMatchObject({ normal: null, inspection: 'waiting' })
    expect(mapOf({ ...sources, reviews: { status: 'error' } }).entry(3).normal).toBe('error')
  })

  const candidates = candidatesOf([1, 11])
  const list = observed(1, seen(1, 11), seen(2, 12))[1]

  it.each<[string, Partial<ShelfMapSources>, 'loading' | 'error']>([
    ['후보를 처음 조회하는 중', { disposal: { status: 'loading' } }, 'loading'],
    ['후보의 첫 조회 실패', { disposal: { status: 'error' } }, 'error'],
    ['관측을 아직 받지 못함', { disposal: candidates, observations: new Map() }, 'loading'],
    ['관측을 처음 조회하는 중', { disposal: candidates, observations: new Map([[1, { status: 'loading' }]]) }, 'loading'],
    ['관측의 첫 조회 실패', { disposal: candidates, observations: new Map([[1, { status: 'error' }]]) }, 'error'],
  ])('%s이면 정상 건수를 정하지 않고 정상으로 표시하지 않는다', (_label, overrides, normal) => {
    expect(resultOf(two(overrides))).toMatchObject({ normal, judged: 2 })
    expect(mapOf(two(overrides)).entry(1).markers).not.toContain('normal')
    expect(mapOf(two(overrides)).entry(1).movedCandidates).toBe(0)
  })

  it.each<[string, Partial<ShelfMapSources>]>([
    ['후보 재조회 실패', { disposal: { ...candidates, stale: true } }],
    ['관측 재조회 실패', { disposal: candidates, observations: new Map([[1, { ...list, stale: true }]]) }],
    ['평가 현황 조회 실패', { disposal: candidates, evaluation: { status: 'error' } }],
  ])('%s에도 받아 둔 후보와 관측으로 정상 건수를 정한다', (_label, overrides) => {
    expect(mapOf(two({ disposal: candidates, ...overrides })).entry(1).normal).toBe(1)
  })

  it.each<[string, Partial<ShelfMapSources>]>([
    ['관측 수가 분석보다 적음', { observations: new Map([observed(1, seen(1, 11))]) }],
    ['관측 수가 분석보다 많음', { observations: new Map([observed(1, seen(1, 11), seen(2, 12), seen(3, 13))]) }],
    ['정상 관측 수가 다름', { observations: new Map([observed(1, seen(1, 11), seen(2, 12, 'MISPLACED'))]) }],
    ['정상 관측의 도서를 알 수 없음', { observations: new Map([observed(1, seen(1, 11), seen(2, null))]) }],
    [
      '후보 목록이 회차 전체보다 적음',
      { disposal: ready({ ...candidates.data, totalCandidates: 2 }) },
    ],
  ])('%s이면 건수를 확정하지 않는다', (_label, overrides) => {
    const sources = two({ disposal: candidates, ...overrides })
    expect(mapOf(sources).entry(1).normal).toBe('mismatch')
    expect(mapOf(sources).entry(1).markers).not.toContain('normal')
  })

  it('불완전한 후보 목록으로는 정상 권수를 표시하지 않는다', () => {
    const incomplete = ready({ ...candidates.data, totalCandidates: 2 })
    expect(mapOf(two({ disposal: incomplete })).entry(1).normal).toBe('mismatch')
  })

  it('관측 조회에서 회차가 없다는 응답을 받으면 배치도 전체가 무효다', () => {
    const sources = two({ observations: new Map([[1, { status: 'sessionMissing' }]]) })
    expect(buildShelfMapModel(sources)).toEqual({ kind: 'sessionMissing' })
  })
})

describe('받은 응답이 서로 맞지 않을 때의 정상 건수', () => {
  type Status = ObservationItem['analysisStatus']
  const seen = (observationId: number, analysisStatus: Status = 'NORMAL') =>
    ({ observationId, analysisStatus, bookId: observationId, matchedBook: { bookId: observationId } }) as ObservationItem
  const observed = (...list: ObservationItem[]) =>
    new Map([[1, ready({ observations: list } as ShelfObservationsResponse)]])
  const candidatesOf = (shelfId: number | null, ...bookIds: number[]) =>
    ready({
      totalCandidates: bookIds.length,
      shelves: bookIds.length
        ? [{ shelf: shelfId === null ? null : { shelfId }, books: bookIds.map((bookId) => ({ bookId })) }]
        : [],
    } as unknown as ShelfCandidatesResponse)
  const judged = (disposalReview: number) => ready({ total: 3, disposalReview, keep: 3 - disposalReview, notEvaluable: 0 })
  const entryOf = (overrides: Partial<ShelfMapSources>) =>
    mapOf(clean({ analysis: ready(analysisOf([1, counts(2)])), ...overrides })).entry(1)

  describe('후보 목록과 평가 현황', () => {
    it.each<[string, Partial<ShelfMapSources>]>([
      ['후보 0건, 평가의 폐기 검토 1건', { disposal: candidatesOf(1), evaluation: judged(1) }],
      [
        '받아 둔 후보 0건(재조회 실패), 새 평가의 폐기 검토 1건',
        { disposal: { ...candidatesOf(1), stale: true }, evaluation: judged(1) },
      ],
      [
        '후보 1건, 평가의 폐기 검토 0건',
        { disposal: candidatesOf(1, 1), evaluation: judged(0), observations: observed(seen(1), seen(2)) },
      ],
    ])('%s이면 정상 건수를 정하지 않고 정상으로 표시하지 않는다', (_label, overrides) => {
      const entry = entryOf(overrides)
      expect(entry.normal).toBe('mismatch')
      expect(entry.markers).not.toContain('normal')
      expect(entry.counts!.normal).toBe(2)
    })

    it.each<[string, Partial<ShelfMapSources>, number]>([
      ['둘 다 0건', { disposal: candidatesOf(1), evaluation: judged(0) }, 2],
      [
        '둘 다 1건',
        { disposal: candidatesOf(1, 1), evaluation: judged(1), observations: observed(seen(1), seen(2)) },
        1,
      ],
      ['둘 다 재조회에 실패해 받아 둔 값', { disposal: { ...candidatesOf(1), stale: true }, evaluation: { ...judged(0), stale: true } }, 2],
      ['평가 결과 없음', { disposal: candidatesOf(1), evaluation: ready(summary(0)) }, 2],
      ['평가 현황의 첫 조회 실패', { disposal: candidatesOf(1), evaluation: { status: 'error' } }, 2],
    ])('%s이면 정상 건수를 정한다', (_label, overrides, normal) => {
      expect(entryOf(overrides).normal).toBe(normal)
    })
  })

  describe('관측 목록과 분석 결과', () => {
    it.each<[string, Parameters<typeof counts>, ObservationItem[]]>([
      ['분석 정상 2건인데 관측 정상이 1건', [2], [seen(1)]],
      ['정상 수는 같고 전체가 다름', [2], [seen(1), seen(2), seen(3, 'MISPLACED')]],
      ['전체·정상은 같고 오배치와 검토 필요가 다름', [1, 1, 0], [seen(1), seen(2, 'REVIEW_REQUIRED')]],
      ['전체·정상은 같고 검토 필요가 오배치로 옴', [1, 0, 1], [seen(1), seen(2, 'MISPLACED')]],
    ])('%s: 후보가 없어도 건수를 확정하지 않는다', (_label, analysisCounts, list) => {
      for (const disposal of [candidatesOf(1), candidatesOf(1, 99)]) {
        const entry = entryOf({
          analysis: ready(analysisOf([1, counts(...analysisCounts)])),
          reviews: ready(list.filter((o) => o.analysisStatus === 'REVIEW_REQUIRED').map((o) => ({ observationId: o.observationId, shelfId: 1, review: null }) as ReviewItem)),
          disposal,
          observations: observed(...list),
        })
        expect(entry.normal).toBe('mismatch')
        expect(entry.markers).not.toContain('normal')
      }
    })

    it('확정 전 회차에서 받은 관측 목록도 분석과 대조한다', () => {
      const entry = entryOf({
        finalized: false,
        disposal: NOT_PRODUCED,
        missing: NOT_PRODUCED,
        evaluation: NOT_PRODUCED,
        observations: observed(seen(1)),
      })
      expect(entry.normal).toBe('mismatch')
      expect(entry.markers).toEqual([])
    })

    it('자동 분석 건수는 자동 상태끼리 대조하며, 검토로 바뀐 최종 상태는 불일치가 아니다', () => {
      const entry = entryOf({
        analysis: ready(analysisOf([1, counts(1, 0, 1)])),
        reviews: ready([{ observationId: 2, shelfId: 1, review: { finalStatus: 'MISPLACED', finalBook: { bookId: 2 } } } as ReviewItem]),
        disposal: candidatesOf(1),
        observations: observed(seen(1), seen(2, 'REVIEW_REQUIRED')),
      })
      expect(entry).toMatchObject({ normal: 1, markers: ['misplaced'] })
    })

    it('검토 대상이 관측 목록에 없는 관측을 가리키면 건수를 확정하지 않는다', () => {
      const entry = entryOf({
        analysis: ready(analysisOf([1, counts(1, 0, 1)])),
        reviews: ready([{ observationId: 9, shelfId: 1, review: { finalStatus: 'MISPLACED', finalBook: { bookId: 9 } } } as ReviewItem]),
        observations: observed(seen(1), seen(2, 'REVIEW_REQUIRED')),
      })
      expect(entry.normal).toBe('mismatch')
    })

    it('관측 목록을 받지 않은 서가는 후보가 없으면 판정 정상 건수를 그대로 쓴다', () => {
      const sources = clean({ analysis: ready(analysisOf([1, counts(2)])), disposal: candidatesOf(1) })
      expect(mapOf(sources).entry(1)).toMatchObject({ normal: 2, markers: ['normal'] })
    })
  })

  describe('검토 결과를 확인하지 못한 서가', () => {
    /** 자동 정상 1건, 검토 대상 1건 */
    const withTarget = (overrides: Partial<ShelfMapSources>) =>
      entryOf({ analysis: ready(analysisOf([1, counts(1, 0, 1)])), ...overrides })
    const pending = [{ observationId: 2, shelfId: 1, review: null } as ReviewItem]

    it.each<[string, Partial<ShelfMapSources>, 'loading' | 'error' | 'mismatch']>([
      ['검토를 처음 조회하는 중', { reviews: { status: 'loading' } }, 'loading'],
      ['검토의 첫 조회 실패', { reviews: { status: 'error' } }, 'error'],
      ['확정 회차인데 검토 기록이 없음', { reviews: ready(pending) }, 'mismatch'],
      ['검토 대상이 목록에서 빠짐', { reviews: ready([]) }, 'mismatch'],
    ])('%s이면 자동 정상만으로 정상 건수를 정하지 않는다', (_label, overrides, normal) => {
      const entry = withTarget(overrides)
      expect(entry.normal).toBe(normal)
      expect(entry.markers).not.toContain('normal')
      // 원본 판정 정상과 검토 집계는 그대로다.
      expect(entry.counts).toMatchObject({ normal: 1, unconfirmed: 1 })
    })

    it('정상적으로 받은 미처리 검토 대상은 확인하지 못한 것이 아니다', () => {
      const entry = withTarget({
        finalized: false,
        reviews: ready(pending),
        disposal: NOT_PRODUCED,
        missing: NOT_PRODUCED,
        evaluation: NOT_PRODUCED,
      })
      expect(entry).toMatchObject({ normal: 1, counts: { reviewRequired: 1, unconfirmed: 0 }, markers: ['reviewRequired'] })
    })

    it('재조회에 실패해도 받아 둔 검토 결과로 정상 건수를 정한다', () => {
      const done = [{ observationId: 2, shelfId: 1, review: { finalStatus: 'NORMAL', finalBook: { bookId: 2 } } } as ReviewItem]
      expect(withTarget({ reviews: ready(done, true) })).toMatchObject({ normal: 2, markers: ['normal'] })
    })
  })

  describe('다른 서가로 옮겨 간 후보', () => {
    it.each<[string, number | null]>([
      ['다른 서가', 2],
      ['서가 미지정', null],
    ])('일부만 %s의 후보여도 정상 건수는 남기고 정상 표시는 붙이지 않는다', (_label, current) => {
      const entry = entryOf({
        shelves: ready([shelf(1), shelf(2)]),
        disposal: candidatesOf(current, 1),
        observations: observed(seen(1), seen(2)),
      })
      expect(entry).toMatchObject({ normal: 1, movedCandidates: 1, disposal: 0, markers: [] })
    })
  })
})

describe('회차의 폐기 검토 후보 목록', () => {
  const list = (totalCandidates: number, ...bookIds: number[]) =>
    ({
      totalCandidates,
      shelves: bookIds.length
        ? [{ shelf: { shelfId: 9 }, candidateCount: bookIds.length, books: bookIds.map((bookId) => ({ bookId })) }]
        : [],
    }) as unknown as ShelfCandidatesResponse
  const judged = (disposalReview: number) => ready({ total: 3, disposalReview, keep: 3 - disposalReview, notEvaluable: 0 })

  it.each<[string, Partial<ShelfMapSources>, boolean]>([
    ['빈 목록(후보 0권)', { disposal: ready(list(0)), evaluation: judged(0) }, true],
    ['후보 수와 맞는 목록', { disposal: ready(list(1, 1)), evaluation: judged(1) }, true],
    ['평가 현황을 아직 모르는 목록', { disposal: ready(list(1, 1)), evaluation: { status: 'loading' } }, true],
    ['후보 수보다 적은 목록', { disposal: ready(list(2, 1)), evaluation: judged(2) }, false],
    ['평가 현황과 다른 목록', { disposal: ready(list(1, 1)), evaluation: judged(2) }, false],
    ['조회 실패', { disposal: { status: 'error' } }, false],
    ['확정 전', { finalized: false, disposal: NOT_PRODUCED, evaluation: NOT_PRODUCED }, false],
  ])('%s의 확인 여부', (_label, overrides, expected) => {
    expect(mapOf(clean(overrides)).candidatesVerified).toBe(expected)
  })

  it('서가가 여럿이어도 후보 목록은 모델을 만들 때 한 번만 읽고, 서가별 결과는 같다', () => {
    let reads = 0
    const data = {
      get totalCandidates() {
        reads += 1
        return 1
      },
      shelves: list(1, 11).shelves,
    } as ShelfCandidatesResponse
    const seen = (bookId: number) =>
      ({ observationId: bookId, analysisStatus: 'NORMAL', matchedBook: { bookId } }) as ObservationItem
    const observed = (...list: ObservationItem[]) => ready({ observations: list } as ShelfObservationsResponse)
    const sources = clean({
      shelves: ready([shelf(1), shelf(2), shelf(3)]),
      analysis: ready(analysisOf([1, counts(2)], [2, counts(1)], [3, counts(1)])),
      disposal: ready(data),
      evaluation: judged(1),
      observations: new Map([
        [1, observed(seen(11), seen(12))],
        [2, observed(seen(21))],
        [3, observed(seen(31))],
      ]),
    })
    reads = 0 // 위의 입력을 만들며 읽은 것은 세지 않는다.
    const model = mapOf(sources)

    expect(reads).toBe(1)
    expect([1, 2, 3].map((id) => [model.entry(id).normal, model.entry(id).movedCandidates])).toEqual([
      [1, 1],
      [1, 0],
      [1, 0],
    ])
  })
})
