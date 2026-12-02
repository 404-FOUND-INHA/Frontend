import type { MatchedBook, ObservationItem, ShelfObservationsResponse } from '@/types/scan/analysis'
import type { ShelfCandidateBook, ShelfCandidatesResponse } from '@/types/scan/evaluation'
import type { MissingCandidateResponse } from '@/types/scan/missingCandidate'
import type { DisposalDecisionResponse } from '@/types/disposal/decision'
import type { MisplacementDecision } from '@/types/scan/misplacement'
import type { BookBrief, ReviewItem, ReviewResult } from '@/types/scan/review'
import { findRelocation, relocationsOf } from '../actions/misplaced/misplacedRecords'
import { disposalDecisionsOf, disposalStateOf, type DisposalState } from '../disposalState'
import { displayStatusOf, type DisplayStatus } from '../observationStatus'
import {
  CLOSED_STATUSES,
  type ShelfMapEntry,
  type ShelfMapEvaluation,
  type ShelfMapModel,
  type ShelfMarker,
  type Source,
} from '../shelfMapModel'
import { estimateExpectedPositions, type ExpectedPosition } from './missingPosition'
import { placedShelfBooks } from './shelfBookOrder'
import { buildShelfScene, type ShelfScene } from './shelfLayout'

// 서가 상세의 표시 모델(순수 함수). 서가별 건수와 점검 상태는 배치도 모델의 값을 그대로 쓰고, 여기서는 관측 도서에
// 사서 검토 결과와 폐기 검토 후보를 연결한다. 서로 다른 기준을 섞지 않는다.
//   - 서가의 도서: 그 회차에 이 서가에서 관측한 것. 도서 한 권이 아니라 관측 한 건이며 observationId로 구분한다.
//     사서가 식별 불가나 제외로 마친 관측은 내부 검토 결과라 서가에 놓지 않는다.
//   - 조치 완료: 이상 관측이 사서의 정상 확정이나 오배치 이동 조치로 끝난 것. 정상으로 표시하고 기록은 따로 남긴다.
//   - 관측의 도서: 자동 분석이 정상·오배치로 판정했거나 사서가 확정한 도서. (Backend가 가치평가하는 대상)
//   - 폐기 검토 권수: 도서의 현재 서가가 이 서가인 후보 (배치도와 같다)
//   - 폐기 검토 표시: 이 서가에서 관측한 도서 가운데 그 회차의 후보 (현재 서가가 어디든)
//   - 소재불명 후보: 이 서가가 예상 서가인 도서. 관측한 것이 아니므로 관측 도서와 건수에 넣지 않는다.
//     청구기호로 예상 위치를 추정할 수 있는 후보만 서가에 자리를 따로 표시한다.

/** 서가에 놓는 관측의 표시 상태 */
export type ShelfBookStatus = Exclude<DisplayStatus, 'UNIDENTIFIED' | 'EXCLUDED'>

export type BookFill = 'plain' | 'misplaced' | 'reviewRequired' | 'unconfirmed' | 'disposal' | 'disposalSelected'

/** 책의 색과 위에 붙이는 표시 */
export interface BookAppearance {
  fill: BookFill
  markers: ShelfMarker[]
}

const STATUS_FILL = {
  NORMAL: 'plain',
  MISPLACED: 'misplaced',
  REVIEW_REQUIRED: 'reviewRequired',
  UNCONFIRMED: 'unconfirmed',
} as const

const STATUS_MARKER: Partial<Record<ShelfBookStatus, ShelfMarker>> = {
  MISPLACED: 'misplaced',
  REVIEW_REQUIRED: 'reviewRequired',
}

/** 도서가 정해진 상태. 폐기 검토는 이 상태에만 있다. */
function isIdentified(status: DisplayStatus): boolean {
  return status === 'NORMAL' || status === 'MISPLACED'
}

/**
 * 점검 상태와 폐기 검토는 따로 표시한다. 색은 점검 상태가 우선이고, 정상인 후보만 폐기 검토 색이다. 유지한 후보는
 * 강조하지 않고, 폐기 대상으로 선정한 도서는 검토 표시 대신 다른 색으로 구분한다. 조치를 모르면 후보로 둔다.
 */
export function bookAppearance(
  status: ShelfBookStatus,
  disposalCandidate: boolean | null,
  state: DisposalState = 'pending',
): BookAppearance {
  const statusMarker = STATUS_MARKER[status]
  const candidate = disposalCandidate === true && isIdentified(status)
  const disposal = candidate && (state === 'pending' || state === 'unknown')
  if (candidate && state === 'selected' && status === 'NORMAL') return { fill: 'disposalSelected', markers: [] }
  return {
    fill: disposal && status === 'NORMAL' ? 'disposal' : STATUS_FILL[status],
    markers: [...(statusMarker ? [statusMarker] : []), ...(disposal ? (['disposal'] as const) : [])],
  }
}

/** 이상 도서의 조치를 마친 근거. moved는 유효한 이동 완료 기록이고, 사서의 정상 확정으로 끝났으면 null이다. */
export interface ShelfResolution {
  moved: MisplacementDecision | null
}

/** 서가에 놓는 관측 도서 한 건 */
export interface ShelfBook {
  observationId: number
  /** 자동 분석 원본 */
  observation: ObservationItem
  /** 지금의 관리 상태. 이동 조치를 마친 오배치는 정상이다. */
  status: ShelfBookStatus
  /** 이상 도서였고 조치를 마쳤으면 그 근거. 처음부터 정상이거나 조치 전이면 null */
  resolution: ShelfResolution | null
  /** 지금은 유효하지 않은 이전 조치 기록. 오배치로 남은 도서에만 있다. */
  invalidDecision: MisplacementDecision | null
  /** 오배치로 판정됐지만 조치 기록을 몰라 상태를 정하지 못했다(status는 UNCONFIRMED). */
  actionUnknown: boolean
  /** 사서 검토 결과. 검토 대상이 아니거나, 검토하지 않았거나, 결과를 모르면 null */
  review: ReviewResult | null
  /**
   * 화면에 보여 줄 도서. 확정한 상태(정상·오배치)면 그 도서, 검토 전이면 자동 매칭 도서다.
   * 결과를 모르는 관측은 null이다.
   */
  book: BookBrief | null
  /** book의 정상 배치 서가 등 추가 정보. 자동 매칭 도서와 같은 도서일 때만 있다. */
  bookDetail: MatchedBook | null
  /**
   * 그 회차의 폐기 검토 후보인가. false는 평가 불가가 없는 평가에서 후보가 아닌 경우뿐이다.
   * 도서가 확정되지 않았거나, 후보 여부를 알 수 없으면 null (false와 다르다)
   */
  disposalCandidate: boolean | null
  /** 폐기 검토 후보의 지금 관리 상태. 후보가 아니거나 후보 여부를 모르면 null */
  disposalState: DisposalState | null
  appearance: BookAppearance
}

export interface ShelfDisposal {
  /** 현재 서가가 이 서가인 후보. observedHere: 그 회차에 이 서가에서 관측했는가. 알 수 없으면 null */
  assigned: (ShelfCandidateBook & { observedHere: boolean | null; state: DisposalState })[]
  /** 이 서가에서 관측했지만 현재 서가가 이 서가가 아닌 조치 전 후보의 권수. 확정할 수 없으면 null */
  observedFromOtherShelves: number | null
}

export type ShelfDetailModel =
  /** 회차가 없다. 아무것도 보여 주지 않는다. */
  | { kind: 'sessionMissing' }
  /** 이 배치도(자료실과 기준 회차)에 없는 서가다. */
  | { kind: 'shelfNotFound' }
  /** 이 배치도의 서가인지 아직 알 수 없다. */
  | { kind: 'pending'; status: 'loading' | 'error' }
  | {
      kind: 'shelf'
      /** 배치도와 같은 서가별 점검 현황 */
      entry: ShelfMapEntry
      evaluation: ShelfMapEvaluation
      /** 관측 목록의 상태. notProduced: 관측이 있을 수 없는 서가(대상 아님, 수신 대기, 이력 없음) */
      observationStatus: Exclude<Source<unknown>['status'], 'sessionMissing'>
      /** 이동 조치를 반영한 서가 표시 순서. 알 수 없으면 null이고, 빈 배열은 놓을 관측 0건이다. */
      books: ShelfBook[] | null
      scene: ShelfScene
      /** 알 수 없으면 null (0건과 다르다) */
      missing: MissingCandidateResponse[] | null
      /** 예상 위치를 추정한 소재불명 후보. 관측 도서나 후보를 모르면 비어 있다. */
      expected: ExpectedPosition[]
      /**
       * 종결되지 않았고 예상 위치를 추정할 수 없는 소재불명 후보. 후보나 관측 도서의 상태를 다 알지 못하면
       * 추정할 수 없다고 판정하지 않고 null이다.
       */
      unlocated: MissingCandidateResponse[] | null
      disposal: ShelfDisposal | null
    }

export interface ShelfDetailSources {
  observations: Source<ShelfObservationsResponse>
  reviews: Source<readonly ReviewItem[]>
  /** 확정한 회차인가 */
  finalized: boolean
  missing: Source<readonly MissingCandidateResponse[]>
  disposal: Source<ShelfCandidatesResponse>
  /** 분석 결과의 조회 상태. 서가를 찾지 못했을 때 없는 서가인지 아직 모르는지를 가른다. */
  analysisStatus: Source<unknown>['status']
  /** 회차의 오배치 조치 기록. 없으면 조치 기록이 없는 것이다. */
  decisions?: Source<readonly MisplacementDecision[]>
  /** 회차의 폐기 조치. 없으면 조치가 없는 것이다. */
  disposalDecisions?: Source<readonly DisposalDecisionResponse[]>
}

/** map은 서가 목록을 받기 전에는 null이고, 그때의 상태가 shelvesStatus다. */
export function buildShelfDetail(
  map: ShelfMapModel | null,
  shelvesStatus: 'loading' | 'error',
  shelfId: number,
  {
    observations,
    reviews,
    finalized,
    missing,
    disposal,
    analysisStatus,
    decisions,
    disposalDecisions,
  }: ShelfDetailSources,
): ShelfDetailModel {
  if (!map) return { kind: 'pending', status: shelvesStatus }
  if (
    map.kind === 'sessionMissing' ||
    observations.status === 'sessionMissing' ||
    decisions?.status === 'sessionMissing' ||
    disposalDecisions?.status === 'sessionMissing'
  ) {
    return { kind: 'sessionMissing' }
  }
  const entry = map.entries.find((e) => e.shelfId === shelfId)
  if (!entry) {
    // 서가 목록에 없는 점검 대상 서가는 분석 결과를 받아야 알 수 있다.
    return analysisStatus === 'loading' || analysisStatus === 'error'
      ? { kind: 'pending', status: analysisStatus }
      : { kind: 'shelfNotFound' }
  }

  const items = observations.status === 'ready' ? observations.data.observations : null
  const reviewByObservation = new Map(
    reviews.status === 'ready' ? reviews.data.map((item) => [item.observationId, item]) : [],
  )
  const candidateIds =
    disposal.status === 'ready'
      ? new Set(disposal.data.shelves.flatMap((group) => group.books.map((book) => book.bookId)))
      : null
  const candidacyOf = (bookId: number): boolean | null => {
    if (candidateIds === null) return null
    if (candidateIds.has(bookId)) return true
    // 평가 불가 도서가 있거나 평가 현황을 모르거나 후보 목록이 전부가 아니면, 후보에 없는 도서를 후보가 아니라고
    // 판정할 수 없다.
    return map.evaluation === 'complete' && map.candidatesVerified ? false : null
  }

  const relocations = relocationsOf(decisions)
  const actions = disposalDecisionsOf(disposalDecisions)
  const observed: ShelfBook[] = []
  for (const observation of items ?? []) {
    const { observationId, matchedBook } = observation
    const item = reviewByObservation.get(observationId)
    const judged = displayStatusOf(observation.analysisStatus, item, finalized)
    const review = observation.analysisStatus === 'REVIEW_REQUIRED' ? (item?.review ?? null) : null
    if (judged === 'UNIDENTIFIED' || judged === 'EXCLUDED') continue
    // 사서가 확정한 도서가 있으면 자동 매칭 도서를 대신한다. 검토 전에는 자동 분석 결과를 보여 준다.
    const shown = judged === 'UNCONFIRMED' ? null : review ? review.finalBook : matchedBook
    const book: BookBrief | null = shown && {
      bookId: shown.bookId,
      registrationNo: shown.registrationNo,
      title: shown.title,
      callNumber: shown.callNumber,
    }
    const actionUnknown = judged === 'MISPLACED' && relocations === 'unknown'
    const known = judged === 'MISPLACED' && relocations !== 'unknown' ? relocations : []
    const movedRecord = findRelocation(known, { observationId, bookId: book?.bookId })
    const status: ShelfBookStatus = movedRecord ? 'NORMAL' : actionUnknown ? 'UNCONFIRMED' : judged
    const resolution: ShelfResolution | null =
      observation.analysisStatus !== 'NORMAL' && status === 'NORMAL' ? { moved: movedRecord } : null
    // 받아 둔 기록이 유효하다고 해도 지금 보이는 도서의 것이 아니면 이 관측의 기록으로 보이지 않는다.
    const invalidDecision =
      status === 'MISPLACED' && relocations !== 'unknown'
        ? (relocations.find((d) => d.observationId === observationId && !d.effective) ?? null)
        : null
    const disposalCandidate = book && isIdentified(status) ? candidacyOf(book.bookId) : null
    const disposalState = disposalCandidate === true ? disposalStateOf(book!.bookId, actions) : null
    observed.push({
      observationId,
      observation,
      status,
      resolution,
      invalidDecision,
      actionUnknown,
      review,
      book,
      bookDetail: book && matchedBook?.bookId === book.bookId ? matchedBook : null,
      disposalCandidate,
      disposalState,
      appearance: bookAppearance(status, disposalCandidate, disposalState ?? undefined),
    })
  }

  const books = items && placedShelfBooks(observed, shelfId)
  let shelfDisposal: ShelfDisposal | null = null
  if (disposal.status === 'ready' && entry.disposal !== null) {
    const assigned = disposal.data.shelves
      .filter((group) => group.shelf?.shelfId === shelfId)
      .flatMap((group) => group.books)
    const assignedIds = new Set(assigned.map((book) => book.bookId))
    const identified = books?.filter((b) => isIdentified(b.status)) ?? []
    const observedIds = new Set(identified.map((b) => b.book?.bookId))
    // 상태를 모르는 관측이 있으면 그 관측의 도서를 알 수 없다.
    const allKnown = books !== null && books.every((b) => b.status !== 'UNCONFIRMED')
    // 후보 목록은 평가를 마친 회차에서, 후보 수와 평가 현황이 맞을 때만 전부라고 할 수 있다.
    const evaluated = map.evaluation === 'complete' || map.evaluation === 'partial'
    const countable =
      allKnown && ((evaluated && map.candidatesVerified) || identified.every((b) => b.disposalCandidate === true))
    shelfDisposal = {
      assigned: assigned.map((book) => ({
        ...book,
        observedHere: observedIds.has(book.bookId) ? true : allKnown ? false : null,
        state: disposalStateOf(book.bookId, actions),
      })),
      // 같은 도서를 두 번 관측해도 한 권이다.
      observedFromOtherShelves: countable
        ? new Set(
            identified
              .filter(
                (b) =>
                  b.disposalCandidate && b.disposalState === 'pending' && !assignedIds.has(b.book!.bookId),
              )
              .map((b) => b.book!.bookId),
          ).size
        : null,
    }
  }

  const missingHere =
    missing.status === 'ready' && entry.missing !== null
      ? missing.data.filter((candidate) => candidate.expectedShelfId === shelfId)
      : null
  // 같은 서가에서 제자리로 옮긴 도서는 새 위치에서 기준이 된다.
  const expected = estimateExpectedPositions(
    missingHere ?? [],
    (books ?? []).flatMap((b) => {
      const moved = b.resolution?.moved
      return b.status === 'NORMAL' && b.book && (!moved || moved.expectedShelf?.shelfId === shelfId)
        ? [{ observationId: b.observationId, book: b.book }]
        : []
    }),
  )

  const referencesKnown = books !== null && books.every((b) => b.status !== 'UNCONFIRMED')
  const located = new Set(expected.map(({ candidate }) => candidate.candidateId))
  const unlocated =
    missingHere && referencesKnown
      ? missingHere.filter((c) => !CLOSED_STATUSES.has(c.status) && !located.has(c.candidateId))
      : null

  return {
    kind: 'shelf',
    entry,
    evaluation: map.evaluation,
    observationStatus: observations.status,
    books,
    scene: buildShelfScene(
      shelfId,
      books && books.map(({ observation }, displayOrder) => ({ ...observation, displayOrder })),
      expected.map(({ candidate: { candidateId }, previous, next }) =>
        previous
          ? { candidateId, afterObservationId: previous.observationId }
          : { candidateId, beforeObservationId: next!.observationId },
      ),
    ),
    missing: missingHere,
    expected,
    unlocated,
    disposal: shelfDisposal,
  }
}
