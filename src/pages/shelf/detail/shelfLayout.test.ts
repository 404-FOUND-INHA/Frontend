import { describe, expect, it } from 'vitest'
import {
  BOOK_GAP,
  BOOK_TONE_COUNT,
  MAX_BOOK_WIDTH,
  MIN_BOOK_WIDTH,
  MIN_DECORATED_SPAN,
  browseOrder,
  buildShelfScene,
  placeObservations,
  visualWidth,
  type BookSlot,
  type LayoutObservation,
} from './shelfLayout'

const observation = (observationId: number, detectedOrder: number, bookWidthCm: number | null = 2.1): LayoutObservation => ({
  observationId,
  detectedOrder,
  matchedBook: { bookWidthCm },
})

/** 왼쪽부터 정해진 간격을 두고 놓이며 높이와 색 번호가 범위 안이다. */
function expectSpaced(slots: readonly BookSlot[]) {
  let left = BOOK_GAP
  for (const slot of slots) {
    expect(slot.left).toBe(left)
    left += slot.width + BOOK_GAP
    expect(slot.width).toBeGreaterThan(0)
    expect(slot.heightRatio).toBeGreaterThan(0)
    expect(slot.heightRatio).toBeLessThanOrEqual(1)
    expect(slot.tone).toBeGreaterThanOrEqual(0)
    expect(slot.tone).toBeLessThan(BOOK_TONE_COUNT)
  }
}

describe('책의 화면 폭', () => {
  it.each<[number | null | undefined, number]>([
    [0.8, MIN_BOOK_WIDTH],
    [2, 26],
    [2.1, 26],
    [3, 30],
    [4, MAX_BOOK_WIDTH],
    [12, MAX_BOOK_WIDTH],
    [null, 28],
    [undefined, 28],
    [0, 28],
    [-3, 28],
    [Number.NaN, 28],
  ])('두께 %s cm는 %i이다', (cm, width) => {
    expect(visualWidth(cm)).toBe(width)
  })
})

describe('관측 도서 놓기', () => {
  it('인식 순서, 같으면 관측 ID 순이고 번호가 비어 있어도 같은 간격이다', () => {
    const unidentified: LayoutObservation = { observationId: 4, detectedOrder: 9, matchedBook: null }
    const { books, width } = placeObservations([
      unidentified,
      observation(9, 7),
      observation(5, 2),
      observation(3, 7, 3),
    ])

    expect(books.map((b) => [b.observationId, b.width])).toEqual([
      [5, 26],
      [3, 30],
      [9, 26],
      [4, 28],
    ])
    expectSpaced(books)
    expect(width).toBe(books.at(-1)!.left + books.at(-1)!.width + BOOK_GAP)
  })

  it('위치 값은 배치에 쓰지 않는다', () => {
    const near = { ...observation(1, 1), xPositionCm: 80 }
    const far = { ...observation(2, 2), xPositionCm: 0 }
    expect(placeObservations([near, far]).books).toEqual(placeObservations([observation(1, 1), observation(2, 2)]).books)
  })

  it('많아도 줄이지 않고 길어진다', () => {
    const many = Array.from({ length: 200 }, (_, index) => observation(index + 1, index + 1))
    const { books, width } = placeObservations(many)

    expect(books).toHaveLength(200)
    expect(books.every((b) => b.width === 26)).toBe(true)
    expect(width).toBe(BOOK_GAP + 200 * (26 + BOOK_GAP))
  })

  it('놓을 책이 없으면 길이가 0이다', () => {
    expect(placeObservations([])).toEqual({ books: [], expected: [], width: 0 })
  })
})

describe('소재불명 예상 위치의 자리', () => {
  const input = [observation(11, 1), observation(12, 2), observation(13, 3)]

  it('지정한 책의 오른쪽에 자리를 만들고 관측 도서의 순서는 바꾸지 않는다', () => {
    const { books, expected, width } = placeObservations(input, [
      { candidateId: 7, afterObservationId: 11 },
      { candidateId: 4, afterObservationId: 11 },
      { candidateId: 9, afterObservationId: 13 },
    ])

    expect(books.map((b) => b.observationId)).toEqual([11, 12, 13])
    expect(expected.map((e) => e.candidateId)).toEqual([7, 4, 9])
    const all = [...books, ...expected].sort((a, b) => a.left - b.left)
    expect(all.map((s) => ('candidateId' in s ? `c${s.candidateId}` : `o${s.observationId}`))).toEqual([
      'o11',
      'c7',
      'c4',
      'o12',
      'o13',
      'c9',
    ])
    expectSpaced(all)
    expect(width).toBe(all.at(-1)!.left + all.at(-1)!.width + BOOK_GAP)
  })

  it('책의 왼쪽에도 자리를 만들고, 양끝의 자리는 서가 길이에 들어간다', () => {
    const { books, expected, width } = placeObservations(input, [
      { candidateId: 2, beforeObservationId: 11 },
      { candidateId: 5, beforeObservationId: 11 },
      { candidateId: 8, afterObservationId: 13 },
    ])

    const all = [...books, ...expected].sort((a, b) => a.left - b.left)
    expect(all.map((s) => ('candidateId' in s ? `c${s.candidateId}` : `o${s.observationId}`))).toEqual([
      'c2',
      'c5',
      'o11',
      'o12',
      'o13',
      'c8',
    ])
    expectSpaced(all)
    expect(all[0].left).toBe(BOOK_GAP)
    expect(width).toBe(all.at(-1)!.left + all.at(-1)!.width + BOOK_GAP)
    expect(books.map((b) => b.width)).toEqual(placeObservations(input).books.map((b) => b.width))
  })

  it('기준 책이 없는 항목은 놓지 않는다', () => {
    const missing = [
      { candidateId: 1, afterObservationId: 99 },
      { candidateId: 2, beforeObservationId: 98 },
    ]
    expect(placeObservations(input, missing).expected).toEqual([])
  })
})

describe('이전·다음의 순서', () => {
  const input = [observation(11, 1), observation(12, 2), observation(13, 3)]
  const keys = (targets: ReturnType<typeof browseOrder>) => targets.map(({ kind, id }) => `${kind[0]}${id}`)

  it('관측 도서와 소재불명 자리를 화면의 왼쪽부터 늘어놓고 장식은 뺀다', () => {
    // 자리를 받은 순서나 번호가 아니라 놓인 위치를 따른다. 관측 번호와 후보 번호는 같아도 서로 다르다.
    const scene = buildShelfScene(1, input, [
      { candidateId: 99, afterObservationId: 13 },
      { candidateId: 11, beforeObservationId: 11 },
      { candidateId: 5, afterObservationId: 11 },
      { candidateId: 4, afterObservationId: 11 },
    ])

    expect(keys(browseOrder(scene))).toEqual(['e11', 'b11', 'e5', 'e4', 'b12', 'b13', 'e99'])
  })

  it('자리가 없으면 관측 순서 그대로이고, 놓을 것이 없으면 비어 있다', () => {
    expect(keys(browseOrder(buildShelfScene(1, [...input].reverse())))).toEqual(['b11', 'b12', 'b13'])
    expect(browseOrder(buildShelfScene(1, null))).toEqual([])
  })
})

describe('3단 서가', () => {
  const input = [observation(11, 1), observation(12, 2)]

  it('가운데 단에만 관측 도서가 있고, 위아래 단은 식별자가 없는 장식이다', () => {
    const scene = buildShelfScene(1, input)

    expect(scene.tiers.map((tier) => tier.kind)).toEqual(['decoration', 'observed', 'decoration'])
    const [top, middle, bottom] = scene.tiers
    expect(middle.books.map((b) => 'observationId' in b && b.observationId)).toEqual([11, 12])
    for (const tier of [top, bottom]) {
      expect(tier.books.some((book) => 'observationId' in book || 'candidateId' in book)).toBe(false)
      expectSpaced(tier.books)
      expect(tier.books.at(-1)!.left + tier.books.at(-1)!.width).toBeGreaterThanOrEqual(MIN_DECORATED_SPAN - BOOK_GAP)
    }
  })

  it('긴 서가는 장식도 끝까지 이어진다', () => {
    const many = Array.from({ length: 40 }, (_, index) => observation(index + 1, index + 1))
    const scene = buildShelfScene(1, many)

    expect(scene.booksWidth).toBeGreaterThan(MIN_DECORATED_SPAN)
    for (const tier of [scene.tiers[0], scene.tiers[2]]) {
      expect(tier.books.at(-1)!.left + tier.books.at(-1)!.width).toBeGreaterThanOrEqual(scene.booksWidth - BOOK_GAP)
    }
  })

  it('같은 입력은 같은 모양이고, 장식의 앞부분은 관측 도서에 따라 달라지지 않는다', () => {
    expect(buildShelfScene(1, input)).toEqual(buildShelfScene(1, [...input].reverse()))
    const empty = buildShelfScene(1, null)
    expect([empty.booksWidth, empty.tiers[1].books]).toEqual([0, []])
    expect([empty.tiers[0], empty.tiers[2]]).toEqual([
      buildShelfScene(1, input).tiers[0],
      buildShelfScene(1, input).tiers[2],
    ])
  })
})
