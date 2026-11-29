import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import { SEED_SESSION_IDS, createSeedData } from '@/mocks/scan/seed'
import { createScanStore } from '@/mocks/scan/store'
import type { AnalysisCounts, ScanAnalysisResponse } from '@/types/scan/analysis'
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

const byShelf = (...groups: [shelfId: number | null, count: number][]) =>
  ({
    totalCandidates: groups.reduce((sum, [, count]) => sum + count, 0),
    shelves: groups.map(([shelfId, candidateCount]) => ({
      shelf: shelfId === null ? null : { shelfId },
      candidateCount,
    })),
  }) as ShelfCandidatesResponse

const summary = (total: number, notEvaluable = 0): EvaluationSummary => ({
  total,
  disposalReview: 0,
  keep: total - notEvaluable,
  notEvaluable,
})

/** 서가 1: 관측 3건 모두 정상, 후보 없음, 평가 불가 없음 */
const clean = (overrides: Partial<ShelfMapSources> = {}): ShelfMapSources => ({
  shelves: ready([shelf(1)]),
  analysis: ready(analysisOf([1, counts(3)])),
  reviews: ready([]),
  finalized: true,
  missing: ready(candidates()),
  disposal: ready(byShelf()),
  evaluation: ready(summary(3)),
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
    ['종결한 소재불명 후보(표시 대상)', { missing: ready(candidates([1, 'RESOLVED'])) }, ['missing']],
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
    expect([entry.missing, entry.disposal]).toEqual([{ total: 4, closed: 2 }, 2])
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
    expect(sum(entries.map((e) => e.missing!.total)) + offMap.missing!.outside + offMap.missing!.unassigned).toBe(
      missing!.totalElements,
    )
    expect(sum(entries.map((e) => e.disposal ?? 0)) + offMap.disposal!.outside + offMap.disposal!.unassigned).toBe(
      disposal!.totalCandidates,
    )
  })

  it('위치를 등록하지 않은 대상 서가는 결과를 유지한 채 지도에서 제외한다', () => {
    const entry = modelOf(REVIEW_PARTIAL).model.entries.find((e) => e.shelfCode === 'B-04')!
    expect(entry).toMatchObject({ placed: false, inspection: 'observed', missing: null, disposal: null })
    expect(entry.counts?.total).toBeGreaterThan(0)
  })

  it('회차를 확정하면 소재불명 후보가 예상 서가에 나타난다', () => {
    const store = createScanStore(createSeedData(), { now: () => Date.parse('2026-11-26T03:00:00Z') })
    expect(modelOf(REVIEW_COMPLETE, store).model.entries.every((e) => e.missing === null)).toBe(true)
    store.finalizeSession(REVIEW_COMPLETE)
    const { model } = modelOf(REVIEW_COMPLETE, store)
    expect(sum(model.entries.map((e) => e.missing!.total))).toBe(21)
    expect(model.evaluation).toBe('none')
  })
})
