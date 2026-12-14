import type { ShelfBook } from './shelfDetailModel'

export const normalizeShelfCallNumber = (text: string) => text.normalize('NFC').replace(/\s+/gu, ' ').trim()

// 점검 서버의 ShelfOrderKey와 같은 순서. 예전 도서에는 복본기호가 청구기호 끝에 들어 있다.
function shelfKey(book: ShelfBook) {
  const raw = book.book?.callNumber && normalizeShelfCallNumber(book.book.callNumber)
  if (!raw) return null
  const suffix = /\s+c\s*\.\s*([0-9]+)$/i.exec(raw)
  const call = suffix ? raw.slice(0, suffix.index) : raw
  const copy = book.bookDetail?.copyNumber?.trim() || suffix?.[1] || ''
  const digits = /^(?:c\s*\.\s*)?([0-9]+)$/i.exec(copy)
  const numericCopy = digits ? BigInt(digits[1]) : null
  return { call, numericCopy: copy ? numericCopy : -1n, copy }
}

type Key = NonNullable<ReturnType<typeof shelfKey>>
type RankedBook = { book: ShelfBook; key: Key; index: number }

const compare = <T extends string | bigint>(a: T, b: T) => (a < b ? -1 : a > b ? 1 : 0)

function compareRank(a: RankedBook, b: RankedBook): number {
  const call = compare(a.key.call, b.key.call)
  if (call) return call
  const x = a.key.numericCopy
  const y = b.key.numericCopy
  if (x === null && y !== null) return 1
  if (y === null && x !== null) return -1
  const copy = x !== null && y !== null ? compare(x, y) : compare(a.key.copy, b.key.copy)
  return copy || a.index - b.index
}

/** 같은 서가에서 이동을 마친 책만 정상 도서 사이에 다시 끼운다. 입력은 API의 촬영 순서다. */
export function placedShelfBooks(observed: ShelfBook[], shelfId: number): ShelfBook[] {
  if (!observed.some((b) => b.resolution?.moved?.expectedShelf?.shelfId === shelfId)) return observed

  const stationary: ShelfBook[] = []
  const anchors: (RankedBook & { slot: number })[] = []
  const moved: RankedBook[] = []
  const originalSlots: number[] = []
  for (const [index, book] of observed.entries()) {
    const key = book.status === 'NORMAL' ? shelfKey(book) : null
    const decision = book.resolution?.moved
    if (key && decision?.expectedShelf?.shelfId === shelfId) {
      moved.push({ book, key, index })
      originalSlots.push(stationary.length)
    } else {
      if (key && !decision) anchors.push({ book, key, index, slot: stationary.length })
      stationary.push(book)
    }
  }

  moved.sort(compareRank)
  const placed: ShelfBook[] = []
  let anchor = 0
  let cursor = 0
  for (const [i, item] of moved.entries()) {
    while (anchor < anchors.length && compareRank(anchors[anchor], item) < 0) anchor++
    const first = anchor === 0 ? 0 : anchors[anchor - 1].slot + 1
    const last = anchors[anchor]?.slot ?? stationary.length
    // 미확인 책만 있는 구간에서는 기존 자리를 최대한 유지한다.
    const slot = Math.min(last, Math.max(first, originalSlots[i]))
    while (cursor < slot) placed.push(stationary[cursor++])
    placed.push(item.book)
  }
  return placed.concat(stationary.slice(cursor))
}

/** 단일 순서 오류일 때만 정면 보기에 예상 위치를 안내한다. 판정과 저장에는 쓰지 않는다. */
export function suggestedPosition(books: ShelfBook[], shelfId: number, observationId: number) {
  const index = books.findIndex(book => book.observationId === observationId)
  const book = books[index]
  if (book?.status !== 'MISPLACED' || book.bookDetail?.expectedShelfId !== shelfId) return null
  const key = shelfKey(book)
  if (!key) return null
  const target = { book, key, index }
  let previous: RankedBook | null = null
  let position = 1
  for (const [i, other] of books.entries()) {
    if (i === index) continue
    if (other.status !== 'NORMAL') return null
    const otherKey = shelfKey(other)
    if (!otherKey) return null
    const item = { book: other, key: otherKey, index: i }
    if (previous && compareRank(previous, item) > 0) return null
    if (compareRank(item, target) < 0) position++
    previous = item
  }
  return position === index + 1 ? null : position
}
