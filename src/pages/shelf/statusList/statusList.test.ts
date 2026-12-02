import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { allDisposalCandidatesQueryOptions } from '@/hooks/scan/useAllDisposalCandidates'
import { QueryClient } from '@tanstack/react-query'
import { getScanStore, resetScanStore } from '@/mocks/scan/store'
import type { EvaluationItem } from '@/types/scan/evaluation'
import { resolveFocus } from '../detail/detailFocus'
import { buildShelfDetail } from '../detail/shelfDetailModel'
import { buildShelfMapModel, toSource, type ShelfMapSources, type ShelfMarker, type Source } from '../shelfMapModel'
import { LEGEND_MARKERS, type ShelfMapStatus } from '../shelfMapText'
import { focusFrom } from '../shelfPaths'
import StatusListSheet from './StatusListSheet'
import { buildStatusList, statusListShelfIds, type StatusList } from './statusListModel'

// 배치도의 상태별 도서 목록. 목록의 권수가 배치도의 서가별 건수와 같고, 확인하지 못한 것을 0권이라 하지 않는지 본다.

beforeEach(() => {
  resetScanStore({ now: () => Date.parse('2026-11-26T03:00:00Z') })
})

const ready = <T,>(data: T) => toSource({ data, isError: false, error: null })
const failed = { status: 'error' } as const

const allSessions = () => getScanStore().getSessions({ size: 100 }).content

/** 한 회차 자료실의 배치도 입력. 관측은 모든 대상 서가의 것을 담는다. */
function load(sessionId: number) {
  const store = getScanStore()
  const session = store.getSession(sessionId)
  const finalized = session.status === 'COMPLETED'
  const analysis = store.getAnalysis(sessionId)
  const candidate = <T,>(read: () => T): Source<T> => (finalized ? ready(read()) : { status: 'notProduced' })
  const sources: ShelfMapSources = {
    shelves: { status: 'ready', stale: false, data: store.getShelves({ zone: session.zone!, includeInactive: true }) },
    analysis: ready(analysis),
    reviews: ready(store.getReviews(sessionId, { size: 100 }).items.content),
    finalized,
    missing: candidate(() => store.getMissingCandidates(sessionId, { size: 100 }).content),
    disposal: candidate(() => store.getDisposalCandidatesByShelf(sessionId)),
    evaluation: candidate(() => store.getDisposalCandidates(sessionId).summary),
    observations: new Map(
      analysis.shelves
        .filter((shelf) => shelf.scanStatus !== 'WAITING')
        .map((shelf) => [shelf.shelfId, ready(store.getShelfObservations(sessionId, shelf.shelfId))]),
    ),
    decisions: ready(store.getMisplacementDecisions(sessionId)),
  }
  const registrations: Source<readonly EvaluationItem[]> = finalized
    ? ready(store.getDisposalCandidates(sessionId, { size: 100 }).page.content)
    : { status: 'loading' }
  const model = modelOf(sources)
  return { sources, model, list: (marker: ShelfMarker) => buildStatusList(model, sources, marker, registrations) }
}
function modelOf(sources: ShelfMapSources) {
  const model = buildShelfMapModel(sources)
  if (model.kind !== 'map') throw new Error('배치도 모델이 필요합니다')
  return model
}
function listed(list: StatusList) {
  if (list.state !== 'list') throw new Error(list.message)
  return list
}
const mapCount = (model: ReturnType<typeof modelOf>, marker: ShelfMarker) =>
  model.entries.reduce((sum, entry) => {
    const value =
      marker === 'normal'
        ? entry.normal
        : marker === 'missing'
          ? entry.missing?.total
          : marker === 'disposal'
            ? entry.disposal
            : entry.counts?.[marker]
    return sum + (typeof value === 'number' ? value : 0)
  }, 0)

describe('상태별 도서 목록', () => {
  it('모든 회차와 상태에서 목록의 권수가 배치도의 서가별 건수 합과 같다', () => {
    const seen = new Set<ShelfMarker>()
    for (const { id, zone } of allSessions()) {
      if (!zone || getScanStore().getAnalysis(id).counts.total === 0) continue
      const { model, list } = load(id)
      for (const marker of LEGEND_MARKERS) {
        const result = list(marker)
        if (result.state === 'unavailable') continue
        expect([id, marker, result.failedShelves, result.total]).toEqual([id, marker, [], mapCount(model, marker)])
        expect(new Set(result.items.map((item) => item.key)).size).toBe(result.items.length)
        for (const item of result.items) {
          expect(model.entries.some((entry) => entry.shelfId === item.shelfId)).toBe(true)
        }
        if (result.items.length) seen.add(marker)
      }
    }
    expect([...seen].sort()).toEqual([...LEGEND_MARKERS].sort())
  })

  it('자료실이 다르면 그 자료실 서가의 도서만 담는다', () => {
    const completed = allSessions().filter((s) => s.status === 'COMPLETED')
    const zones = new Map(completed.map((s) => [s.zone, s.id]))
    expect(zones.size).toBeGreaterThan(1)
    const lists = [...zones.values()].map((id) => listed(load(id).list('normal')).items.map((item) => item.shelfCode))
    expect(lists[0]).not.toEqual(lists[1])
  })

  it('검토 필요 도서는 인식 정보와 관측 순서만 보여 주고 도서 정보를 만들지 않는다', () => {
    const items = allSessions()
      .filter((s) => s.status === 'REVIEW')
      .flatMap((s) => listed(load(s.id).list('reviewRequired')).items)
    expect(items.length).toBeGreaterThan(0)
    for (const item of items) {
      expect(item.registrationNo).toBeNull()
      expect(item.note).toMatch(/^관측 순서 \d+번째/)
      expect(item.callNumber).toMatch(/인식/)
    }
  })

  it('이동 조치를 마친 오배치는 오배치에서 빠지고 정상에 담긴다', () => {
    const before = load(2)
    const target = listed(before.list('misplaced')).items[0]
    if (target.focus.kind !== 'observation') throw new Error('관측 항목이 필요합니다')
    getScanStore().saveMisplacementDecision(2, target.focus.observationId, { decision: 'RELOCATED' })
    const after = load(2)
    expect(listed(after.list('misplaced')).items.map((item) => item.key)).not.toContain(target.key)
    expect(listed(after.list('normal')).items.find((item) => item.key === target.key)?.note).toMatch(/서가로 이동 완료$/)
  })

  it('조치 기록을 받지 못하면 오배치를 0권이나 정상으로 말하지 않는다', () => {
    const { sources } = load(2)
    const broken = { ...sources, decisions: failed }
    const model = modelOf(broken)
    expect(model.entries.reduce((sum, e) => sum + (e.counts?.misplaced ?? 0), 0)).toBe(0)
    expect(model.entries.some((e) => e.markers.includes('normal') && (e.counts?.unconfirmed ?? 0) > 0)).toBe(false)
    expect(buildStatusList(model, broken, 'misplaced')).toMatchObject({ total: null, failed: true })
    expect(buildStatusList(model, broken, 'normal')).toMatchObject({ total: null, failed: true })
  })

  it('조회에 실패하거나 일부 서가를 모르면 권수를 말하지 않는다', () => {
    const { sources } = load(2)
    const broken = { ...sources, missing: failed, analysis: sources.analysis }
    expect(buildStatusList(modelOf(broken), broken, 'missing')).toMatchObject({ total: null, failed: true, items: [] })

    const [shelfId] = statusListShelfIds(modelOf(sources), 'misplaced')
    const partial = { ...sources, observations: new Map(sources.observations).set(shelfId, failed) }
    const result = listed(buildStatusList(modelOf(partial), partial, 'misplaced'))
    expect(result.total).toBeNull()
    expect(result.failedShelves.map((shelf) => shelf.shelfId)).toEqual([shelfId])

    const waiting = { ...sources, observations: new Map() }
    expect(buildStatusList(modelOf(waiting), waiting, 'misplaced')).toMatchObject({ total: null, loading: true })

    const noAnalysis = { ...sources, analysis: failed }
    expect(buildStatusList(modelOf(noAnalysis), noAnalysis, 'normal')).toMatchObject({ total: null, failed: true })
  })

  it('후보 전체 조회는 페이지가 나뉘어도 모두 모은다', async () => {
    const store = getScanStore()
    const original = store.getDisposalCandidates.bind(store)
    const session = allSessions().find(
      (s) => s.status === 'COMPLETED' && original(s.id).summary.disposalReview > 1,
    )!
    const spy = vi.spyOn(store, 'getDisposalCandidates').mockImplementation((id, params) =>
      original(id, { ...params, size: 1 }),
    )
    const items = await new QueryClient().fetchQuery(allDisposalCandidatesQueryOptions(session.id))
    expect(items).toHaveLength(original(session.id).summary.disposalReview)
    expect(spy.mock.calls.length).toBe(items.length)
  })

  it('목록은 도서 정보와 서가를 보여 주고, 실패는 0권이나 결과 없음으로 쓰지 않는다', () => {
    const render = (list: StatusList) =>
      renderToStaticMarkup(
        createElement(
          MemoryRouter,
          null,
          createElement(StatusListSheet, {
            marker: 'misplaced',
            roomName: '인문자료실 (3층)',
            list,
            detailPath: (id: number) => `/shelf/${id}`,
            onRetry: () => {},
            onClose: () => {},
          }),
        ),
      ).replaceAll('<!-- -->', '')
    const full = listed(load(2).list('misplaced'))
    const html = render(full)
    expect(html).toContain(`오배치 ${full.total}권`)
    expect(html).toContain('인문자료실 (3층)')
    expect(html).toContain(`등록번호 ${full.items[0].registrationNo} · ${full.items[0].shelfCode} 서가`)
    expect(html).toContain(`href="/shelf/${full.items[0].shelfId}"`)

    const empty = render({ state: 'list', items: [], total: 0, loading: false, failed: false, failedShelves: [] })
    expect(empty).toContain('오배치 0권')
    expect(empty).toContain('해당하는 도서가 없습니다.')

    const error = render({ state: 'list', items: [], total: null, loading: false, failed: true, failedShelves: [] })
    expect(error).toContain('도서 목록을 불러오지 못했습니다.')
    expect(error).not.toContain('0권')
    expect(error).not.toContain('해당하는 도서가 없습니다.')
  })
})

describe('목록에서 고른 도서', () => {
  function detailOf(sessionId: number, shelfId: number) {
    const { sources, model } = load(sessionId)
    const detail = buildShelfDetail(model, 'loading', shelfId, {
      ...sources,
      observations: sources.observations.get(shelfId) ?? { status: 'notProduced' },
      analysisStatus: 'ready',
    })
    if (detail.kind !== 'shelf') throw new Error('서가 상세 모델이 필요합니다')
    const status: ShelfMapStatus = {
      analysis: 'ready',
      reviews: sources.reviews.status,
      missing: sources.missing.status,
      disposal: sources.disposal.status,
      evaluation: model.evaluation,
    }
    return { detail, status }
  }

  it('서가에 자리가 있으면 고르고, 없으면 위치를 만들지 않고 목록에서 알린다', () => {
    const kinds = new Set<string>()
    for (const { id, zone } of allSessions()) {
      if (!zone || getScanStore().getAnalysis(id).counts.total === 0) continue
      for (const marker of LEGEND_MARKERS) {
        const list = load(id).list(marker)
        if (list.state !== 'list') continue
        for (const item of list.items) {
          const { detail, status } = detailOf(id, item.shelfId)
          const result = resolveFocus(detail, status, item.focus)
          expect([id, item.key, result?.kind]).not.toContain('notFound')
          expect(result).not.toBeNull()
          if (item.focus.kind === 'observation') {
            expect(result).toEqual({ kind: 'select', target: { kind: 'book', id: item.focus.observationId } })
          }
          if (item.focus.kind === 'missing') {
            const { candidateId } = item.focus
            const located = detail.expected.some((p) => p.candidate.candidateId === candidateId)
            expect(result?.kind).toBe(located ? 'select' : 'candidate')
          }
          kinds.add(`${item.focus.kind}:${result?.kind}`)
        }
      }
    }
    expect(kinds).toContain('missing:candidate')
    expect(kinds).toContain('observation:select')
  })

  it('조회 중이면 기다리고, 없는 대상은 찾을 수 없다고 한다', () => {
    const { detail, status } = detailOf(2, load(2).model.entries.find((e) => e.counts)!.shelfId)
    const focus = { kind: 'observation', observationId: 999999 } as const
    expect(resolveFocus(detail, status, focus)).toEqual({ kind: 'notFound' })
    expect(resolveFocus({ ...detail, observationStatus: 'loading', books: null }, status, focus)).toBeNull()
    expect(resolveFocus({ ...detail, observationStatus: 'error', books: null }, status, focus)).toBeNull()
  })

  it('이동 기록에서 알 수 있는 선택 대상만 읽는다', () => {
    expect(focusFrom({ focus: { kind: 'missing', candidateId: 3 } })).toEqual({ kind: 'missing', candidateId: 3 })
    for (const state of [null, {}, { focus: { kind: 'toString' } }, { focus: { kind: 'disposal', bookId: 'a' } }]) {
      expect(focusFrom(state)).toBeNull()
    }
  })
})
