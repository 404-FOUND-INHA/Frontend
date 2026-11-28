import { describe, expect, it } from 'vitest'
import { DEFAULT_SHELF_WIDTH_CM } from '../mapGeometry'
import {
  BOOK_TONE_COUNT,
  DEFAULT_BOOK_WIDTH_CM,
  buildShelfScene,
  placeObservations,
  type BookSlot,
  type LayoutObservation,
} from './shelfLayout'

const observation = (
  observationId: number,
  detectedOrder: number,
  xPositionCm: number | null,
  bookWidthCm: number | null = 2,
): LayoutObservation => ({ observationId, detectedOrder, xPositionCm, matchedBook: { bookWidthCm } })

/** 왼쪽부터 겹치지 않고 서가 안에 있으며 폭이 있다. */
function expectInside(books: readonly BookSlot[], widthCm: number) {
  let right = 0
  for (const book of books) {
    expect(book.widthCm).toBeGreaterThan(0)
    expect(book.leftCm).toBeGreaterThanOrEqual(right - 1e-9)
    right = book.leftCm + book.widthCm
    expect(right).toBeLessThanOrEqual(widthCm + 1e-9)
    expect(book.heightRatio).toBeGreaterThan(0)
    expect(book.heightRatio).toBeLessThanOrEqual(1)
    expect(book.tone).toBeGreaterThanOrEqual(0)
    expect(book.tone).toBeLessThan(BOOK_TONE_COUNT)
  }
}

describe('위치 값으로 놓기', () => {
  it('위치가 모두 쓸 만하면 그 자리에 두께대로 놓고, 다음 책을 넘지 않게 줄인다', () => {
    const unidentified: LayoutObservation = { observationId: 4, detectedOrder: 4, xPositionCm: 40, matchedBook: null }
    const { placement, books } = placeObservations(
      [observation(1, 1, 0, 3), observation(2, 2, 10, 8), observation(3, 3, 12, null), unidentified],
      90,
    )

    expect(placement).toBe('position')
    expect(books.map((b) => [b.observationId, b.leftCm, b.widthCm])).toEqual([
      [1, 0, 3],
      [2, 10, 2], // 두께 8이지만 다음 책까지 2
      [3, 12, DEFAULT_BOOK_WIDTH_CM],
      [4, 40, DEFAULT_BOOK_WIDTH_CM],
    ])
    expectInside(books, 90)
  })

  it('마지막 책은 서가의 오른쪽 끝을 넘지 않는다', () => {
    const { placement, books } = placeObservations([observation(1, 1, 89, 5)], 90)
    expect([placement, books[0].widthCm]).toEqual(['position', 1])
  })

  it.each<[string, (number | null)[], number | null]>([
    ['위치가 하나라도 없으면', [0, null, 20], 90],
    ['위치가 모두 없으면', [null, null, null], 90],
    ['음수 위치가 있으면', [-1, 10, 20], 90],
    ['서가 폭 밖의 위치가 있으면', [0, 10, 95], 90],
    ['마지막 책의 자리가 서가 끝에 없으면', [0, 10, 89.9], 90],
    ['순서와 반대로 놓인 위치가 있으면', [0, 20, 10], 90],
    ['같은 위치가 있으면', [0, 10, 10], 90],
    ['너무 가깝게 겹치면', [0, 10, 10.1], 90],
    ['중간 위치가 서가 밖이면', [0, 120, 20], 90],
    ['위치가 숫자가 아니면', [0, Number.NaN, 20], 90],
    ['위치가 무한대이면', [0, 10, Number.POSITIVE_INFINITY], 90],
    ['서가 폭을 모르면', [0, 10, 20], null],
    ['서가 폭이 0이면', [0, 10, 20], 0],
  ])('%s 서가 전체를 순서로 놓는다', (_label, positions, shelfWidth) => {
    const input = positions.map((x, index) => observation(index + 1, index + 1, x))
    const { placement, books } = placeObservations(input, shelfWidth)

    expect(placement).toBe('order')
    expect(books.map((b) => b.observationId)).toEqual([1, 2, 3])
    expect(books[0].leftCm).toBe(0)
    expectInside(books, shelfWidth || DEFAULT_SHELF_WIDTH_CM)
  })
})

describe('순서로 놓기', () => {
  it('인식 순서, 같으면 관측 ID 순이고 번호가 비어 있어도 붙여 놓는다', () => {
    const { books } = placeObservations(
      [observation(9, 7, null), observation(5, 2, null), observation(3, 7, null)],
      90,
    )
    expect(books.map((b) => b.observationId)).toEqual([5, 3, 9])
    expect(books[1].leftCm).toBeCloseTo(2.1)
    expect(books[2].leftCm).toBeCloseTo(4.2)
  })

  it('서가에 다 들어가지 않을 만큼 많아도 빠짐없이 줄여 담는다', () => {
    const many = Array.from({ length: 200 }, (_, index) => observation(index + 1, index + 1, null, 3))
    const { books } = placeObservations(many, 90)

    expect(books).toHaveLength(200)
    expectInside(books, 90)
    expect(books.at(-1)!.leftCm + books.at(-1)!.widthCm).toBeCloseTo(90)
  })

  it('두께가 0이거나 음수이면 기본 폭을 쓴다', () => {
    const { books } = placeObservations([observation(1, 1, null, 0), observation(2, 2, null, -3)], 90)
    expect(books.map((b) => b.widthCm)).toEqual([DEFAULT_BOOK_WIDTH_CM, DEFAULT_BOOK_WIDTH_CM])
  })
})

describe('3단 서가', () => {
  const input = [observation(11, 1, 0), observation(12, 2, 5)]

  it('가운데 단에만 관측 도서가 있고, 위아래 단은 식별자가 없는 장식이다', () => {
    const scene = buildShelfScene(1, 90, input)

    expect(scene.tiers.map((tier) => tier.kind)).toEqual(['decoration', 'observed', 'decoration'])
    const [top, middle, bottom] = scene.tiers
    expect(middle.books.map((b) => 'observationId' in b && b.observationId)).toEqual([11, 12])
    for (const tier of [top, bottom]) {
      expect(tier.books.length).toBeGreaterThan(5)
      expect(tier.books.some((book) => 'observationId' in book)).toBe(false)
      expectInside(tier.books, scene.widthCm)
    }
  })

  it('같은 입력은 같은 모양이고, 장식은 관측 도서에 따라 달라지지 않는다', () => {
    expect(buildShelfScene(1, 90, input)).toEqual(buildShelfScene(1, 90, [...input].reverse()))
    const empty = buildShelfScene(1, 90, null)
    expect(empty.tiers[1].books).toEqual([])
    expect([empty.tiers[0], empty.tiers[2]]).toEqual([
      buildShelfScene(1, 90, input).tiers[0],
      buildShelfScene(1, 90, input).tiers[2],
    ])
  })

  it('서가 폭을 모르면 기본 폭으로 그린다', () => {
    expect(buildShelfScene(1, null, input).widthCm).toBe(DEFAULT_SHELF_WIDTH_CM)
  })
})
