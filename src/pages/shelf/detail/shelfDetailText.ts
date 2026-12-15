import { ANALYSIS_STATUS_LABEL, STATUS_REASON_LABEL } from '@/pages/scan/scanAnalysisView'
import type { Source } from '../shelfMapModel'
import type { ShelfMapStatus } from '../shelfMapText'
import type { ExpectedPosition } from './missingPosition'
import type { ShelfBook, ShelfBookStatus } from './shelfDetailModel'

// 서가 상세의 도서 표시 문구(순수 함수). 알 수 없는 값은 만들지 않고 알 수 없다고 쓴다.

export const BOOK_STATUS_LABEL: Record<ShelfBookStatus, string> = {
  ...ANALYSIS_STATUS_LABEL,
  UNCONFIRMED: '검토 결과 확인 불가',
}

/** 도서의 상태 이름. 조치 기록을 몰라 정하지 못한 것은 검토 결과를 모르는 것과 구분한다. */
export const bookStatusLabel = ({ status, actionUnknown }: Pick<ShelfBook, 'status' | 'actionUnknown'>) =>
  actionUnknown ? '조치 결과 확인 불가' : BOOK_STATUS_LABEL[status]

/**
 * 서가의 책을 읽어 주는 이름. 책등에는 글이 없어 색과 표시의 내용을 여기에 담는다. 화면에 보이지 않는 이름에만
 * 관측 순서를 넣어, 도서를 모르는 책도 서로 구분한다.
 */
export function bookAccessibleName(book: ShelfBook): string {
  return [
    `관측 순서 ${book.observation.detectedOrder}번째`,
    bookStatusLabel(book),
    book.disposalState === 'selected'
      ? '폐기 대상'
      : book.disposalCandidate === true && book.disposalState !== 'kept'
        ? '폐기 검토'
        : null,
    book.book?.title,
  ]
    .filter(Boolean)
    .join(', ')
}

/** 예상 위치 표시를 읽어 주는 이름 */
export const expectedAccessibleName = ({ candidate }: ExpectedPosition) =>
  `소재불명 도서의 예상 위치, 청구기호 기준 추정, ${candidate.book.title}`

/** 정상 기준 도서의 청구기호 순서에서 어디로 추정했는지 */
export function expectedPositionText({ previous, next }: ExpectedPosition): string {
  if (!previous) return '첫 번째 정상 기준 도서 앞'
  if (!next) return '마지막 정상 기준 도서 뒤'
  return `${previous.book.callNumber} 다음, ${next.book.callNumber} 앞`
}

/**
 * 예상 위치를 아직 판단하지 못한 까닭. 판단을 마쳐 추정할 수 없는 후보에는 쓰지 않는다.
 * observations는 서가의 관측 목록, reviews는 사서 검토 결과의 조회 상태다.
 */
export function pendingPositionText(observations: Source<unknown>['status'], reviews: Source<unknown>['status']): string {
  if (observations === 'error' || reviews === 'error') return '위치 정보 조회 실패'
  if (observations === 'loading' || reviews === 'loading') return '위치 확인 중'
  return '위치 판단 보류'
}

export interface CardContext {
  /** 확정한 회차인가 */
  finalized: boolean
  status: Pick<ShelfMapStatus, 'disposal' | 'evaluation'>
}

/** 확정한 도서의 폐기 검토 여부 */
export function disposalText(
  { disposalCandidate, disposalState }: ShelfBook,
  { finalized, status }: CardContext,
): string {
  if (!finalized) return '확정 후 산출'
  if (disposalState === 'selected') return '폐기 대상 선정'
  if (disposalState === 'kept') return '유지'
  if (disposalState === 'unknown') return '대상 (조치 확인 불가)'
  if (disposalCandidate !== null) return disposalCandidate ? '대상' : '대상 아님'
  if (status.disposal === 'loading' || status.evaluation === 'loading') return '불러오는 중'
  if (status.disposal === 'ready' && (status.evaluation === 'none' || status.evaluation === 'allNotEvaluable')) {
    return '미산출'
  }
  return '확인 불가'
}

/** 오배치 도서의 정상 배치 서가. 자동 매칭 도서가 아니면 이 정보를 알 수 없다. */
export function expectedShelfText({ bookDetail }: ShelfBook): string {
  if (!bookDetail) return '확인 불가'
  return bookDetail.expectedShelfCode ? `${bookDetail.expectedShelfCode} 서가` : '미지정'
}

export interface Field {
  label: string
  value: string
  /** 값이 서가 이름인 정상 배치 항목. 색으로 강조한다. */
  highlight?: boolean
}

export interface BookCardView {
  /** 카드 위의 점검 상태 배지. 폐기 검토 후보인 정상 도서는 폐기 검토만 알리므로 null이다. */
  statusLabel: string | null
  disposalCandidate: boolean
  /** 폐기 대상으로 선정한 도서. 실제 제적과는 다르다. */
  disposalSelected: boolean
  /** 도서를 확정한 관측의 도서와 항목. 그 밖에는 null */
  identified: { title: string; callNumber: string; fields: Field[] } | null
  /** 도서를 확정하지 않은 관측의 인식 정보. fields가 비면 인식 정보가 없다. */
  vision: { reason: string | null; fields: Field[] } | null
  /** 검토 전의 자동 매칭 도서 */
  matched: { title: string; callNumber: string; registrationNo: string } | null
}

/** 관측에서 인식한 값. 받지 못한 항목은 빼고 돌려준다. */
export function recognizedFields(observation: ShelfBook['observation']): Field[] {
  const text = observation.ocrText?.trim()
  const recognized: [string, string | null][] = [
    ['책등 원문', text && text !== observation.detectedLabelRaw && text !== observation.detectedTitle ? text : null],
    ['인식 라벨', observation.detectedLabelRaw],
    ['인식 제목', observation.detectedTitle],
    ['분류기호', observation.detectedClassificationNo],
    ['도서기호', observation.detectedBookSymbol],
    ['복본기호', observation.detectedCopyNumber],
  ]
  return recognized.flatMap(([label, value]) => (value ? [{ label, value }] : []))
}

export function bookCardView(book: ShelfBook, context: CardContext): BookCardView {
  const { observation, status } = book
  // 조치 기록만 모르는 도서는 어떤 도서인지 안다.
  const identified = status === 'NORMAL' || status === 'MISPLACED' || book.actionUnknown
  // 폐기 검토 배지는 조치를 기다리는 후보에만 붙인다. 폐기 대상은 따로 알리고, 유지한 도서는 정상이다.
  const awaiting = book.disposalCandidate === true && book.disposalState !== 'kept' && book.disposalState !== 'selected'
  const selected = book.disposalState === 'selected'
  const base = {
    statusLabel: status === 'NORMAL' && (awaiting || selected) ? null : bookStatusLabel(book),
    disposalCandidate: awaiting,
    disposalSelected: selected,
  }

  if (identified) {
    const fields: Field[] = [{ label: '등록번호', value: book.book?.registrationNo ?? '확인 불가' }]
    if (status === 'MISPLACED') {
      const highlight = Boolean(book.bookDetail?.expectedShelfCode)
      fields.push({ label: '정상 배치', value: expectedShelfText(book), ...(highlight && { highlight }) })
    }
    fields.push({ label: '폐기 검토', value: disposalText(book, context) })
    return {
      ...base,
      identified: {
        title: book.book?.title ?? '도서 정보 확인 불가',
        callNumber: book.book?.callNumber ?? '',
        fields,
      },
      vision: null,
      matched: null,
    }
  }

  return {
    ...base,
    identified: null,
    vision: {
      reason: observation.statusReason && STATUS_REASON_LABEL[observation.statusReason],
      fields: recognizedFields(observation),
    },
    matched: book.book,
  }
}
