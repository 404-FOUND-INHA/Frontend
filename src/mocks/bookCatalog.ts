import type { BookCatalog, CatalogFilter, CatalogItem, CatalogStatistics, Inspection } from '@/types/bookCatalog'
import type { PageResponse } from '@/types/scan/api'
import { getDisposalDecisionStore } from './disposal/decisionStore'
import { getScanStore } from './scan/store'
import type { MockData, MockEvaluation } from './scan/types'

function paginate<T>(items: T[], page: number, size: number): PageResponse<T> {
  return {
    content: items.slice(page * size, (page + 1) * size),
    page, size, totalElements: items.length, totalPages: Math.ceil(items.length / size),
  }
}

function distribution<T extends string>(values: T[]) {
  const result = new Map<T, number>()
  for (const value of values) result.set(value, (result.get(value) ?? 0) + 1)
  return Array.from(result, ([status, count]) => ({ status, count }))
}

export function mockStatistics(): CatalogStatistics {
  const data = getScanStore().snapshot()
  const shelves = new Map(data.shelves.map((s) => [s.id, s]))
  const rooms = new Map<string, CatalogStatistics['rooms'][number]>()
  for (const book of data.books) {
    const shelf = book.currentShelfId === null ? undefined : shelves.get(book.currentShelfId)
    const zone = shelf?.zone ?? null
    const floorNo = shelf?.floorNo ?? null
    const shelfId = zone ? null : shelf?.id ?? null
    const key = JSON.stringify([zone, floorNo, shelfId])
    const group = rooms.get(key)
    if (group) group.count++
    else rooms.set(key, { zone, floorNo, shelfId, shelfCode: zone ? null : shelf?.shelfCode ?? null, count: 1 })
  }
  return {
    counts: mockCatalog({ view: 'ALL', page: 0 }, data).counts,
    statuses: distribution(data.books.map((b) => b.lifecycleStatus)),
    loans: distribution(data.books.map((b) => b.loanStatus)),
    rooms: Array.from(rooms.values()).sort((a, b) => b.count - a.count),
  }
}

export function mockCatalog(filter: CatalogFilter, data: MockData = getScanStore().snapshot()): BookCatalog {
  const shelves = new Map(data.shelves.map((s) => [s.id, s]))
  const completed = new Set(data.sessions.filter((s) => s.status === 'COMPLETED').map((s) => s.id))
  const latest = new Map<number, MockEvaluation>()
  for (const e of data.evaluations) {
    const run = data.evaluationRunStates?.[e.sessionId]
    if (!completed.has(e.sessionId) || (run && run !== 'COMPLETED')) continue
    const prev = latest.get(e.bookId)
    if (!prev || prev.evaluatedAt < e.evaluatedAt || (prev.evaluatedAt === e.evaluatedAt && prev.id < e.id)) {
      latest.set(e.bookId, e)
    }
  }
  const decisions = getDisposalDecisionStore().byEvaluation(data)
  const term = filter.keyword?.toLowerCase()
  const counts: BookCatalog['counts'] = { total: 0, candidates: 0, confirmed: 0, evaluatedAt: null }
  const items: CatalogItem[] = []
  for (const b of data.books) {
    const shelf = b.currentShelfId === null ? undefined : shelves.get(b.currentShelfId)
    if (filter.zone && (shelf?.zone !== filter.zone || shelf.floorNo !== (filter.floorNo ?? null))) continue
    if (filter.unassigned && b.currentShelfId !== null) continue
    if (filter.shelfId && filter.shelfId !== b.currentShelfId) continue
    if (filter.lifecycleStatus && filter.lifecycleStatus !== b.lifecycleStatus) continue
    if (filter.loanStatus && filter.loanStatus !== b.loanStatus) continue
    if (filter.category && !(b.classificationNo || b.callNumber).startsWith(filter.category)) continue
    if (filter.fromYear && (!b.publishedYear || b.publishedYear < filter.fromYear)) continue
    if (filter.toYear && (!b.publishedYear || b.publishedYear > filter.toYear)) continue
    if (term && ![b.title, b.author, b.publisher, b.isbn, b.registrationNo, [b.callNumber, b.copyNumber].join(' ')]
      .some((s) => s?.toLowerCase().includes(term))) continue
    const evaluation = latest.get(b.id)
    const decision = evaluation && decisions.get(evaluation.id)
    let disposal: CatalogItem['disposal'] = null
    if (decision === 'DISPOSE') {
      disposal = 'CONFIRMED'
      counts.confirmed++
    } else if (evaluation?.candidateStatus === 'DISPOSAL_REVIEW' && decision !== 'KEEP' && b.lifecycleStatus !== 'DISPOSED') {
      disposal = 'CANDIDATE'
      counts.candidates++
    }
    counts.total++
    if (evaluation && (!counts.evaluatedAt || evaluation.evaluatedAt > counts.evaluatedAt)) {
      counts.evaluatedAt = evaluation.evaluatedAt
    }
    if (filter.view !== 'ALL' && filter.view !== disposal) continue
    items.push({
      id: b.id, title: b.title, registrationNo: b.registrationNo, callNumberRaw: b.callNumber,
      publishedYear: b.publishedYear ?? null, loanStatus: b.loanStatus,
      copyNumber: b.copyNumber, lifecycleStatus: b.lifecycleStatus, shelfCode: shelf?.shelfCode ?? null, disposal,
    })
  }
  items.sort((a, b) => {
    switch (filter.sort) {
      case 'TITLE': return a.title.localeCompare(b.title, 'ko') || a.id - b.id
      case 'CALL_NUMBER': return a.callNumberRaw.localeCompare(b.callNumberRaw, 'ko') ||
        (a.copyNumber ?? '').localeCompare(b.copyNumber ?? '', 'ko', { numeric: true }) || a.id - b.id
      case 'YEAR': return (b.publishedYear ?? 0) - (a.publishedYear ?? 0) || b.id - a.id
      default: return b.id - a.id
    }
  })
  return { counts, books: paginate(items, filter.page, 20) }
}

export function mockInspections(bookId: number, page: number): PageResponse<Inspection> {
  const data = getScanStore().snapshot()
  const rows: Inspection[] = []
  const add = (sessionId: number, at: string | null, shelfId: number, result: Inspection['result']) => {
    const session = data.sessions.find((s) => s.id === sessionId)!
    const evaluation = data.evaluations.find((e) => e.sessionId === sessionId && e.bookId === bookId)
    rows.push({
      sessionId, sessionName: session.sessionName, result,
      inspectedAt: at ?? session.finalizedAt ?? session.startedAt ?? session.createdAt,
      shelfCode: data.shelves.find((s) => s.id === shelfId)?.shelfCode ?? null,
      finalScore: evaluation?.finalScore ?? null, evaluatedAt: evaluation?.evaluatedAt ?? null,
    })
  }
  const reviews = new Map(data.reviews.map((r) => [r.observationId, r]))
  for (const o of data.observations) {
    const review = reviews.get(o.id)
    if ((review ? review.finalBookId : o.bookId) !== bookId) continue
    const result = review?.finalStatus ?? o.analysisStatus
    if (result !== 'NORMAL' && result !== 'MISPLACED') continue
    const moved = data.misplacementDecisions?.some((d) => d.observationId === o.id && d.bookId === bookId &&
      !d.invalidatedAt && d.decision === 'RELOCATED')
    add(o.sessionId, o.detectedAt, o.shelfId, moved ? 'RELOCATED' : result)
  }
  for (const m of data.missingCandidates) {
    if (m.bookId === bookId) add(m.sessionId, m.createdAt, m.expectedShelfId, m.status)
  }
  rows.sort((a, b) => b.inspectedAt.localeCompare(a.inspectedAt) || b.sessionId - a.sessionId)
  return paginate(rows, page, 10)
}
