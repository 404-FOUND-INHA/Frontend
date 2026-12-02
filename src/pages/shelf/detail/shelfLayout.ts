import type { ObservationItem } from '@/types/scan/analysis'

// 3단 서가의 도서 배치(순수 함수). 길이의 단위는 기본 배율의 화면 px이고 서가 안쪽 왼쪽 끝이 0이다.
// 폭과 간격은 책을 구분하고 고르기 위한 화면 값이다. 가로 위치는 이동 조치를 반영한 순서로 정한다.
// 책이 많으면 줄이지 않고 서가를 가로로 늘린다.
// 선반 단수 정보가 없어 가운데 단에만 관측 도서를 놓는다. 가운데라는 자리는 실제로 발견한 단이 아니며,
// 위·아래 단은 장식이라 도서 식별자가 없다. 책의 높이와 색 번호도 관측 값이 아니라 모양을 위한 값이다.

export const BOOK_GAP = 7
export const MIN_BOOK_WIDTH = 26
export const MAX_BOOK_WIDTH = 34
/** 두께를 모르는 책의 두께 */
export const DEFAULT_BOOK_WIDTH_CM = 2.5
/** 두꺼운 책은 조금 더 넓게 그린다. 이 두께에서 가장 좁고, 1cm마다 WIDTH_PER_CM만큼 넓다. */
const THIN_BOOK_CM = 2
const WIDTH_PER_CM = 4

/** 서가 안쪽 높이에 대한 책 높이의 비율 */
const HEIGHT_RATIOS = [0.78, 0.9, 0.72, 0.86, 0.82, 0.94, 0.76]
/** 상태 색이 없는 책에 번갈아 쓰는 색의 수 */
export const BOOK_TONE_COUNT = 8

const DECORATION_WIDTHS = [28, 36, 24, 32, 40, 26, 34]
/** 관측 도서가 적어도 장식이 서가를 채우도록 만드는 최소 길이. 서가보다 긴 부분은 그리지 않는다. */
export const MIN_DECORATED_SPAN = 720

export interface BookSlot {
  left: number
  width: number
  heightRatio: number
  /** 0 이상 BOOK_TONE_COUNT 미만 */
  tone: number
}

export interface ObservedSlot extends BookSlot {
  observationId: number
}

/** 관측하지 못한 소재불명 후보의 예상 위치. 관측 도서가 아니다. */
export interface ExpectedSlot extends BookSlot {
  candidateId: number
}

/**
 * 예상 위치를 둘 곳. afterObservationId 책의 바로 오른쪽이거나 beforeObservationId 책의 바로 왼쪽이다.
 * 같은 곳의 항목은 받은 순서다.
 */
export type ExpectedInsert = { candidateId: number } & ({ afterObservationId: number } | { beforeObservationId: number })

export type ShelfTier =
  | { kind: 'decoration'; books: BookSlot[] }
  | { kind: 'observed'; books: ObservedSlot[]; expected: ExpectedSlot[] }

export interface ShelfScene {
  /** 가운데 단의 책이 차지하는 길이(양끝 간격 포함). 놓을 책이 없으면 0 */
  booksWidth: number
  /** 위에서 아래 순서 */
  tiers: ShelfTier[]
}

export type LayoutObservation = Pick<ObservationItem, 'observationId' | 'detectedOrder'> & {
  matchedBook: { bookWidthCm: number | null } | null
  displayOrder?: number
}

/** 화면에 그리는 책의 폭. 두께를 모르면 기본 두께로 정한다. */
export function visualWidth(bookWidthCm: number | null | undefined): number {
  const known = typeof bookWidthCm === 'number' && Number.isFinite(bookWidthCm) && bookWidthCm > 0
  const cm = known ? bookWidthCm : DEFAULT_BOOK_WIDTH_CM
  const width = Math.round(MIN_BOOK_WIDTH + (cm - THIN_BOOK_CM) * WIDTH_PER_CM)
  return Math.min(MAX_BOOK_WIDTH, Math.max(MIN_BOOK_WIDTH, width))
}

const looksOf = (seed: number) => ({
  heightRatio: HEIGHT_RATIOS[seed % HEIGHT_RATIOS.length],
  tone: seed % BOOK_TONE_COUNT,
})

/**
 * 관측 도서 전부를 한 단에 놓는다. 표시 순서를 지정하지 않으면 촬영 순서를 따른다.
 * 예상 위치는 관측 도서의 순서를 바꾸지 않고 그 사이에 자리를 만든다.
 */
export function placeObservations(
  observations: readonly LayoutObservation[],
  inserts: readonly ExpectedInsert[] = [],
): { books: ObservedSlot[]; expected: ExpectedSlot[]; width: number } {
  const sorted = [...observations].sort(
    (a, b) =>
      (a.displayOrder ?? a.detectedOrder) - (b.displayOrder ?? b.detectedOrder) || a.observationId - b.observationId,
  )
  const books: ObservedSlot[] = []
  const expected: ExpectedSlot[] = []
  let left = BOOK_GAP
  const take = (width: number) => {
    const at = left
    left += width + BOOK_GAP
    return { left: at, width }
  }
  const insert = (side: 'beforeObservationId' | 'afterObservationId', observationId: number) => {
    for (const item of inserts) {
      if ((item as Partial<Record<typeof side, number>>)[side] !== observationId) continue
      const { candidateId } = item
      expected.push({ candidateId, ...take(visualWidth(null)), ...looksOf(candidateId) })
    }
  }
  for (const { observationId, matchedBook } of sorted) {
    insert('beforeObservationId', observationId)
    books.push({ observationId, ...take(visualWidth(matchedBook?.bookWidthCm)), ...looksOf(observationId) })
    insert('afterObservationId', observationId)
  }
  return { books, expected, width: books.length > 0 ? left : 0 }
}

/** 서가에서 고를 수 있는 것: 관측 도서(id는 observationId)와 소재불명 예상 위치(id는 candidateId) */
export interface BrowseTarget {
  kind: 'book' | 'expected'
  id: number
}

/** 가운데 단에서 고를 수 있는 것을 화면의 왼쪽부터 늘어놓는다. 이전·다음의 순서이며 장식은 담지 않는다. */
export function browseOrder({ tiers }: ShelfScene): BrowseTarget[] {
  return tiers
    .flatMap((tier) =>
      tier.kind === 'observed'
        ? [
            ...tier.books.map(({ left, observationId }) => ({ left, kind: 'book' as const, id: observationId })),
            ...tier.expected.map(({ left, candidateId }) => ({ left, kind: 'expected' as const, id: candidateId })),
          ]
        : [],
    )
    .sort((a, b) => a.left - b.left)
    .map(({ kind, id }) => ({ kind, id }))
}

/** 장식용 책. 같은 seed는 항상 같은 모양이다. */
function decorationBooks(span: number, seed: number): BookSlot[] {
  const books: BookSlot[] = []
  let left = BOOK_GAP
  for (let index = 0; left < span; index += 1) {
    const pick = Math.abs(seed + index)
    const width = DECORATION_WIDTHS[pick % DECORATION_WIDTHS.length]
    books.push({
      left,
      width,
      heightRatio: HEIGHT_RATIOS[(pick * 3) % HEIGHT_RATIOS.length],
      tone: (pick * 5) % BOOK_TONE_COUNT,
    })
    left += width + BOOK_GAP
  }
  return books
}

/** observations가 null이면(알 수 없거나 관측 대상이 아니면) 가운데 단을 비운다. */
export function buildShelfScene(
  shelfId: number,
  observations: readonly LayoutObservation[] | null,
  inserts: readonly ExpectedInsert[] = [],
): ShelfScene {
  const { books, expected, width } = placeObservations(observations ?? [], inserts)
  const span = Math.max(width, MIN_DECORATED_SPAN)
  return {
    booksWidth: width,
    tiers: [
      { kind: 'decoration', books: decorationBooks(span, shelfId) },
      { kind: 'observed', books, expected },
      { kind: 'decoration', books: decorationBooks(span, shelfId + 3) },
    ],
  }
}
