import type { ObservationItem } from '@/types/scan/analysis'
import { DEFAULT_SHELF_WIDTH_CM } from '../mapGeometry'

// 3단 서가의 도서 배치(순수 함수). 가로 길이의 단위는 cm이고 서가 안쪽 왼쪽 끝이 0이다.
// 선반 단수 정보가 없어 가운데 단에만 관측 도서를 놓는다. 가운데라는 자리는 실제로 발견한 단이 아니며,
// 위·아래 단은 장식이라 도서 식별자가 없다. 책의 높이와 색 번호도 관측 값이 아니라 모양을 위한 값이다.
//
// xPositionCm의 기준점과 방향은 API 계약에 정해져 있지 않다. 서가 왼쪽 끝에서 책의 왼쪽까지라고 잠정 가정해
// 그림에만 쓰고, 그렇게 놓을 수 없는 값이 하나라도 있으면 서가 전체를 detectedOrder 순서로 놓는다.

/** 두께를 모르는 책의 폭 */
export const DEFAULT_BOOK_WIDTH_CM = 2.5
/** 위치 값으로 놓을 때 책 하나에 필요한 최소 폭. 이보다 좁게 겹치는 위치는 쓰지 않는다. */
export const MIN_BOOK_WIDTH_CM = 0.5
/** 순서로 놓을 때의 책 사이 간격 */
const ORDER_GAP_CM = 0.1

/** 서가 안쪽 높이에 대한 책 높이의 비율 */
const HEIGHT_RATIOS = [0.78, 0.9, 0.72, 0.86, 0.82, 0.94, 0.76]
/** 상태 색이 없는 책에 번갈아 쓰는 색의 수 */
export const BOOK_TONE_COUNT = 8

const DECORATION_WIDTHS_CM = [4.2, 5.6, 3.4, 4.8, 6.2, 4, 5]
const DECORATION_GAP_CM = 0.4

export interface BookSlot {
  leftCm: number
  widthCm: number
  heightRatio: number
  /** 0 이상 BOOK_TONE_COUNT 미만 */
  tone: number
}

export interface ObservedSlot extends BookSlot {
  observationId: number
}

/** position: 위치 값으로 놓았다. order: 인식 순서로 놓았다(위치를 뜻하지 않는다). */
export type PlacementMode = 'position' | 'order'

export type ShelfTier =
  | { kind: 'decoration'; books: BookSlot[] }
  | { kind: 'observed'; placement: PlacementMode; books: ObservedSlot[] }

export interface ShelfScene {
  /** 그림에 쓰는 서가 안쪽 폭. 서가 폭을 모르면 기본 폭이다. */
  widthCm: number
  /** 위에서 아래 순서 */
  tiers: ShelfTier[]
}

export type LayoutObservation = Pick<ObservationItem, 'observationId' | 'detectedOrder' | 'xPositionCm'> & {
  matchedBook: { bookWidthCm: number | null } | null
}

const isLength = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

const thicknessOf = ({ matchedBook }: LayoutObservation) =>
  isLength(matchedBook?.bookWidthCm) ? matchedBook.bookWidthCm : DEFAULT_BOOK_WIDTH_CM

const slotOf = ({ observationId }: LayoutObservation, leftCm: number, widthCm: number): ObservedSlot => ({
  observationId,
  leftCm,
  widthCm,
  heightRatio: HEIGHT_RATIOS[observationId % HEIGHT_RATIOS.length],
  tone: observationId % BOOK_TONE_COUNT,
})

/** 위치 값으로 놓은 결과. 위치가 없거나, 서가를 벗어나거나, 순서대로 벌어져 있지 않으면 null */
function placeByPosition(sorted: readonly LayoutObservation[], shelfWidthCm: number): ObservedSlot[] | null {
  const slots: ObservedSlot[] = []
  for (const [index, observation] of sorted.entries()) {
    const left = observation.xPositionCm
    // 다음 책의 왼쪽(마지막 책은 서가의 오른쪽 끝)까지가 이 책이 쓸 수 있는 폭이다.
    const next = index + 1 < sorted.length ? sorted[index + 1].xPositionCm : shelfWidthCm
    if (left === null || next === null) return null
    const room = Math.min(next, shelfWidthCm) - left
    if (!(left >= 0 && room >= MIN_BOOK_WIDTH_CM)) return null
    slots.push(slotOf(observation, left, Math.min(thicknessOf(observation), room)))
  }
  return slots
}

/** 왼쪽부터 순서대로 붙여 놓는다. 서가보다 길면 모두 같은 비율로 줄여 전부 담는다. */
function placeByOrder(sorted: readonly LayoutObservation[], shelfWidthCm: number): ObservedSlot[] {
  const total = sorted.reduce((sum, o) => sum + thicknessOf(o), 0) + ORDER_GAP_CM * Math.max(0, sorted.length - 1)
  const scale = Math.min(1, shelfWidthCm / total)
  let left = 0
  return sorted.map((observation) => {
    const width = thicknessOf(observation) * scale
    const slot = slotOf(observation, left, width)
    left += width + ORDER_GAP_CM * scale
    return slot
  })
}

/** 관측 도서 전부를 한 단에 놓는다. 순서는 detectedOrder, 같으면 관측 ID다. */
export function placeObservations(
  observations: readonly LayoutObservation[],
  shelfWidthCm: number | null,
): { placement: PlacementMode; books: ObservedSlot[] } {
  const sorted = [...observations].sort(
    (a, b) => a.detectedOrder - b.detectedOrder || a.observationId - b.observationId,
  )
  const positioned = sorted.length > 0 && isLength(shelfWidthCm) ? placeByPosition(sorted, shelfWidthCm) : null
  return positioned
    ? { placement: 'position', books: positioned }
    : { placement: 'order', books: placeByOrder(sorted, isLength(shelfWidthCm) ? shelfWidthCm : DEFAULT_SHELF_WIDTH_CM) }
}

/** 장식용 책. 같은 seed는 항상 같은 모양이다. */
function decorationBooks(widthCm: number, seed: number): BookSlot[] {
  const books: BookSlot[] = []
  let left = 0
  for (let index = 0; widthCm - left >= MIN_BOOK_WIDTH_CM; index += 1) {
    const pick = Math.abs(seed + index)
    const width = Math.min(DECORATION_WIDTHS_CM[pick % DECORATION_WIDTHS_CM.length], widthCm - left)
    books.push({
      leftCm: left,
      widthCm: width,
      heightRatio: HEIGHT_RATIOS[(pick * 3) % HEIGHT_RATIOS.length],
      tone: (pick * 5) % BOOK_TONE_COUNT,
    })
    left += width + DECORATION_GAP_CM
  }
  return books
}

/** observations가 null이면(알 수 없거나 관측 대상이 아니면) 가운데 단을 비운다. */
export function buildShelfScene(
  shelfId: number,
  shelfWidthCm: number | null,
  observations: readonly LayoutObservation[] | null,
): ShelfScene {
  const widthCm = isLength(shelfWidthCm) ? shelfWidthCm : DEFAULT_SHELF_WIDTH_CM
  return {
    widthCm,
    tiers: [
      { kind: 'decoration', books: decorationBooks(widthCm, shelfId) },
      { kind: 'observed', ...placeObservations(observations ?? [], shelfWidthCm) },
      { kind: 'decoration', books: decorationBooks(widthCm, shelfId + 3) },
    ],
  }
}
