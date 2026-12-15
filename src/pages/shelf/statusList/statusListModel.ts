import { STATUS_REASON_LABEL } from '@/pages/scan/scanAnalysisView'
import { MISSING_STATUS_LABEL } from '@/pages/scan/scanResultsView'
import type { EvaluationItem } from '@/types/scan/evaluation'
import { buildShelfDetail, type ShelfBook } from '../detail/shelfDetailModel'
import { disposalDecisionsOf, disposalStateOf } from '../disposalState'
import {
  CLOSED_STATUSES,
  type ShelfMapEntry,
  type ShelfMapModel,
  type ShelfMapSources,
  type ShelfMarker,
  type Source,
} from '../shelfMapModel'
import type { DetailFocus } from '../shelfPaths'

// 배치도에서 상태를 골랐을 때의 도서 목록(순수 함수). 배치도의 서가별 건수와 같은 대상을 담는다. 건수와 맞는 도서를
// 다 확인하지 못한 서가가 있으면 전체 권수를 말하지 않는다(0권과 다르다).

export interface StatusListItem {
  key: string
  shelfId: number
  shelfCode: string
  title: string
  /** 청구기호. 식별하지 못한 관측은 인식 라벨이다. */
  callNumber: string
  /** 화면에 쓰는 등록번호. 식별하지 못한 관측에는 없다. */
  registrationNo: string | null
  /** 관측 순서, 확인 상태처럼 덧붙이는 정보 */
  note: string | null
  /** 서가 상세에서 고를 대상 */
  focus: DetailFocus
}

export type StatusList =
  /** 이 상태를 산출하지 않았다. */
  | { state: 'unavailable'; message: string }
  | {
      state: 'list'
      /** 확인한 도서. 배치도의 서가 순서다. */
      items: StatusListItem[]
      /** 모든 서가를 확인했을 때의 권수. 아니면 null */
      total: number | null
      loading: boolean
      failed: boolean
      /** 도서를 확인하지 못한 서가. 서가를 가리지 않는 실패면 비어 있다. */
      failedShelves: { shelfId: number; shelfCode: string }[]
    }

type MapModel = Extract<ShelfMapModel, { kind: 'map' }>

/** 관측 목록에서 도서를 찾는 상태 */
type ObservedMarker = 'normal' | 'misplaced' | 'reviewRequired'

const isObserved = (marker: ShelfMarker): marker is ObservedMarker =>
  marker === 'normal' || marker === 'misplaced' || marker === 'reviewRequired'

const BOOK_FILTER: Record<ObservedMarker, (book: ShelfBook) => boolean> = {
  // 서가 화면의 정상은 폐기 검토 후보가 아닌 정상 도서다.
  normal: (book) => book.status === 'NORMAL' && book.disposalCandidate !== true,
  misplaced: (book) => book.status === 'MISPLACED',
  reviewRequired: (book) => book.status === 'REVIEW_REQUIRED',
}

/** 목록을 만들려면 관측을 조회해야 하는 서가 */
export function statusListShelfIds(model: MapModel, marker: ShelfMarker): number[] {
  if (!isObserved(marker)) return []
  return model.entries.filter((entry) => (entry.counts?.[marker] ?? 0) > 0).map((entry) => entry.shelfId)
}

function listOf(
  items: StatusListItem[],
  { loading = false, failed = false, failedShelves = [] as { shelfId: number; shelfCode: string }[] } = {},
): StatusList {
  const incomplete = loading || failed || failedShelves.length > 0
  return {
    state: 'list',
    items,
    total: incomplete ? null : items.length,
    loading,
    failed: failed || failedShelves.length > 0,
    failedShelves,
  }
}

const unavailable = (message: string): StatusList => ({ state: 'unavailable', message })

function observedItem(
  entry: ShelfMapEntry,
  { observationId, observation, status, book, resolution }: ShelfBook,
): StatusListItem {
  const base = {
    key: `observation:${observationId}`,
    shelfId: entry.shelfId,
    shelfCode: entry.shelfCode,
    focus: { kind: 'observation', observationId } as const,
  }
  // 검토 전의 자동 매칭 도서는 확정한 도서가 아니라서 인식한 값만 보여 준다.
  if (status === 'REVIEW_REQUIRED' || !book) {
    const reason = observation.statusReason && STATUS_REASON_LABEL[observation.statusReason]
    return {
      ...base,
      title: observation.detectedTitle || observation.ocrText?.trim() || '제목 인식 정보 없음',
      callNumber: observation.detectedLabelRaw ? `인식 라벨 ${observation.detectedLabelRaw}` : '라벨 인식 정보 없음',
      registrationNo: null,
      note: [`관측 순서 ${observation.detectedOrder}번째`, reason].filter(Boolean).join(' · '),
    }
  }
  // 서가명은 점검에서 발견한 서가다. 이동한 도서는 옮긴 곳을 함께 알린다.
  const movedTo = resolution?.moved?.expectedShelf?.shelfCode
  return {
    ...base,
    title: book.title,
    callNumber: book.callNumber,
    registrationNo: book.registrationNo,
    note: movedTo ? `${movedTo} 서가로 이동 완료` : null,
  }
}

function observedList(model: MapModel, sources: ShelfMapSources, marker: ObservedMarker): StatusList {
  const { analysis, reviews, decisions } = sources
  if (analysis.status !== 'ready') {
    return listOf([], { loading: analysis.status === 'loading', failed: analysis.status !== 'loading' })
  }

  const items: StatusListItem[] = []
  const failedShelves: { shelfId: number; shelfCode: string }[] = []
  let loading = false
  for (const entry of model.entries) {
    const { counts, shelfId, shelfCode } = entry
    if (!counts) continue
    const expected = marker === 'normal' ? entry.normal : counts[marker]
    const fail = () => failedShelves.push({ shelfId, shelfCode })
    // 검토 결과나 조치 기록을 모르는 관측은 어느 상태인지 알 수 없다. 확인한 도서는 담되 이 서가를 다 확인했다고 하지 않는다.
    const unknownReview = counts.unconfirmed > 0
    if (unknownReview) {
      if (reviews.status === 'loading' || decisions?.status === 'loading') loading = true
      else fail()
    }
    if (expected === 'loading') {
      loading = true
      continue
    }
    if (typeof expected !== 'number') {
      if (!unknownReview) fail()
      continue
    }
    if (counts[marker] === 0) continue
    const observations: Source<unknown>['status'] = sources.observations.get(shelfId)?.status ?? 'loading'
    if (observations === 'loading') {
      loading = true
      continue
    }
    const detail = buildShelfDetail(model, 'loading', shelfId, {
      ...sources,
      observations: sources.observations.get(shelfId)!,
      analysisStatus: analysis.status,
    })
    const books = detail.kind === 'shelf' ? detail.books?.filter(BOOK_FILTER[marker]) : undefined
    // 관측 목록이 배치도의 건수와 맞지 않으면 어느 도서가 해당하는지 확정할 수 없다.
    if (!books || books.length !== expected) {
      if (!unknownReview) fail()
      continue
    }
    items.push(...books.map((book) => observedItem(entry, book)))
  }
  return listOf(items, { loading, failedShelves })
}

function missingList(model: MapModel, { missing }: ShelfMapSources): StatusList {
  if (missing.status === 'notProduced') return unavailable('소재불명 후보는 회차 확정 후 산출됩니다.')
  if (missing.status !== 'ready') {
    return listOf([], { loading: missing.status === 'loading', failed: missing.status !== 'loading' })
  }
  return listOf(
    model.entries.flatMap(({ shelfId, shelfCode }) =>
      missing.data
        // 조치를 마친 후보는 배치도의 권수에 없다. 기록은 서가 상세에서 본다.
        .filter((candidate) => candidate.expectedShelfId === shelfId && !CLOSED_STATUSES.has(candidate.status))
        .map(({ candidateId, book, status }) => ({
          key: `missing:${candidateId}`,
          shelfId,
          shelfCode,
          title: book.title,
          callNumber: book.callNumber,
          registrationNo: book.registrationNo,
          note: MISSING_STATUS_LABEL[status],
          focus: { kind: 'missing', candidateId } as const,
        })),
    ),
  )
}

function disposalList(
  model: MapModel,
  { disposal, disposalDecisions }: ShelfMapSources,
  registrations: Source<readonly EvaluationItem[]>,
): StatusList {
  if (disposal.status === 'notProduced') return unavailable('폐기 검토 후보는 회차 확정 후 산출됩니다.')
  if (disposal.status !== 'ready') {
    return listOf([], { loading: disposal.status === 'loading', failed: disposal.status !== 'loading' })
  }
  const noResult = model.evaluation === 'none' || model.evaluation === 'allNotEvaluable'
  if (noResult && disposal.data.totalCandidates === 0) return unavailable('폐기 검토 후보가 산출되지 않았습니다.')

  const actions = disposalDecisionsOf(disposalDecisions)
  const decisionsLoading = disposalDecisions?.status === 'loading'
  const registrationOf = new Map(
    registrations.status === 'ready' ? registrations.data.map((item) => [item.bookId, item.registrationNo]) : [],
  )
  const unknownRegistration = registrations.status === 'loading' ? '불러오는 중' : '확인 불가'
  const items: StatusListItem[] = []
  const failedShelves: { shelfId: number; shelfCode: string }[] = []
  for (const { shelfId, shelfCode, disposal: count } of model.entries) {
    const books = disposal.data.shelves
      .filter((group) => group.shelf?.shelfId === shelfId)
      .flatMap((group) => group.books)
      .filter((book) => disposalStateOf(book.bookId, actions) === 'pending')
    if (count !== null && books.length !== count) failedShelves.push({ shelfId, shelfCode })
    else if (count === null && model.evaluation !== 'loading' && !decisionsLoading) {
      failedShelves.push({ shelfId, shelfCode })
    }
    if (count === null || books.length !== count) continue
    items.push(
      ...books.map(({ bookId, title, callNumber }) => ({
        key: `disposal:${bookId}`,
        shelfId,
        shelfCode,
        title,
        callNumber,
        registrationNo: registrationOf.get(bookId) ?? unknownRegistration,
        note: null,
        focus: { kind: 'disposal', bookId } as const,
      })),
    )
  }
  return listOf(items, { loading: model.evaluation === 'loading' || decisionsLoading, failedShelves })
}

/** registrations는 폐기 검토 목록의 등록번호를 찾는 조회이며 다른 상태에서는 쓰지 않는다. */
export function buildStatusList(
  model: MapModel,
  sources: ShelfMapSources,
  marker: ShelfMarker,
  registrations: Source<readonly EvaluationItem[]> = { status: 'loading' },
): StatusList {
  if (sources.analysis.status === 'notProduced') return unavailable('점검 이력이 없어 도서 상태를 알 수 없습니다.')
  if (marker === 'missing') return missingList(model, sources)
  if (marker === 'disposal') return disposalList(model, sources, registrations)
  return observedList(model, sources, marker)
}
