import { describe, expect, it } from 'vitest'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import { findInvariantViolations } from './invariants'
import { SEED_SESSION_IDS, SEED_ZONES, createSeedData } from './seed'
import { createScanStore } from './store'
import type { MockData } from './types'

const { COMPLETED_LATEST, COMPLETED_PREVIOUS, REVIEW_COMPLETE } = SEED_SESSION_IDS
const storeOf = (data: MockData = createSeedData()) => createScanStore(data)
const codes = (shelves: { shelfCode: string }[]) => shelves.map((s) => s.shelfCode)

function errorOf(run: () => unknown): [number, string] {
  try {
    run()
  } catch (error) {
    const { status, code } = error as ApiError
    return [status, code]
  }
  throw new Error('오류가 필요합니다')
}

describe('서가 목록', () => {
  it('기본은 사용 중 서가만이고, 비활성을 포함해 자료실로 거를 수 있다', () => {
    const store = storeOf()
    expect(codes(store.getShelves({ zone: SEED_ZONES.HUMANITIES }))).toEqual(['A-01', 'A-02', 'A-03'])
    expect(codes(store.getShelves({ zone: ` ${SEED_ZONES.HUMANITIES} `, includeInactive: true }))).toEqual([
      'A-01',
      'A-02',
      'A-03',
      'A-04',
    ])
    expect(store.getShelves({ zone: '없는 자료실' })).toEqual([])
    // 공백 자료실은 전체다.
    expect(store.getShelves({ zone: '  ', includeInactive: true })).toHaveLength(createSeedData().shelves.length)
    expect(errorOf(() => store.getShelves({ includeInactive: 'true' as unknown as boolean }))).toEqual([
      400,
      ERROR_CODE.INVALID_INPUT,
    ])
  })

  it('표시 순서(없으면 뒤), 서가 ID 순이다', () => {
    const data = createSeedData()
    const orders: Record<string, number | null> = { 'A-01': null, 'A-02': 2, 'A-03': 1 }
    data.shelves.forEach((s) => s.shelfCode in orders && (s.displayOrder = orders[s.shelfCode]))
    expect(codes(storeOf(data).getShelves({ zone: SEED_ZONES.HUMANITIES }))).toEqual(['A-03', 'A-02', 'A-01'])
  })

  it('도서 수는 현재 서가가 그 서가인 도서의 수다', () => {
    const data = createSeedData()
    const store = storeOf(data)
    for (const shelf of store.getShelves({ includeInactive: true })) {
      expect(shelf.bookCount).toBe(data.books.filter((b) => b.currentShelfId === shelf.id).length)
    }
  })

  it('시드는 위치를 등록하지 않은 서가와 크기가 없는 서가를 가지며 정합성을 지킨다', () => {
    const shelves = storeOf().getShelves({ includeInactive: true })
    expect(codes(shelves.filter((s) => s.mapX === null || s.mapY === null))).toEqual(['F-01', 'B-04'])
    expect(shelves.find((s) => s.shelfCode === 'D-02')).toMatchObject({ mapX: 200, mapY: 40, widthCm: null })
    expect(findInvariantViolations(createSeedData())).toEqual([])
  })
})

describe('서가 단건', () => {
  it('비활성 서가를 포함해 목록과 같은 응답이고, 없는 서가는 SHELF_001이다', () => {
    const store = storeOf()
    const shelves = store.getShelves({ includeInactive: true })
    expect(shelves.some((s) => !s.active)).toBe(true)
    for (const shelf of shelves) expect(store.getShelf(shelf.id)).toStrictEqual(shelf)
    for (const id of [0, -1, 9999]) {
      expect(errorOf(() => store.getShelf(id))).toEqual([404, ERROR_CODE.SHELF_NOT_FOUND])
    }
    expect(errorOf(() => store.getShelf(1.5))).toEqual([400, ERROR_CODE.INVALID_INPUT])
  })
})

describe('서가별 폐기 검토 후보', () => {
  it('회차 전체의 후보를 담고 목록 조회와 서가·점수가 일치한다', () => {
    const store = storeOf()
    const list = store.getDisposalCandidates(COMPLETED_LATEST, { size: 100 }).page.content
    const { totalCandidates, shelves } = store.getDisposalCandidatesByShelf(COMPLETED_LATEST)

    expect(totalCandidates).toBe(23)
    expect(shelves.reduce((sum, g) => sum + g.candidateCount, 0)).toBe(23)
    for (const group of shelves) {
      const items = list.filter((item) => item.shelf?.shelfId === group.shelf?.shelfId)
      expect(group.shelf).toEqual(items[0].shelf)
      expect(group.books.map((b) => [b.bookId, b.finalScore])).toEqual(items.map((i) => [i.bookId, i.finalScore]))
      expect([group.candidateCount, group.maxScore]).toEqual([items.length, items[0].finalScore])
    }
  })

  it('후보 수가 많은 순, 같으면 서가 코드 순이고 서가 미지정은 마지막이다', () => {
    const data = createSeedData()
    // 후보를 A-02에 1권, A-01에 1권, A-03에 2권, 서가 미지정에 19권 둔다.
    const placed: (number | null)[] = [2, 1, 3, 3]
    data.evaluations
      .filter((e) => e.sessionId === COMPLETED_LATEST && e.candidateStatus === 'DISPOSAL_REVIEW')
      .forEach((e, index) => (data.books.find((b) => b.id === e.bookId)!.currentShelfId = placed[index] ?? null))

    const { shelves } = storeOf(data).getDisposalCandidatesByShelf(COMPLETED_LATEST)

    expect(shelves.map((g) => [g.shelf?.shelfCode ?? null, g.candidateCount])).toEqual([
      ['A-03', 2],
      ['A-01', 1],
      ['A-02', 1],
      [null, 19],
    ])
  })

  it('후보가 없으면 빈 목록이고, 회차가 없거나 ID가 잘못되면 오류다', () => {
    const store = storeOf()
    for (const sessionId of [COMPLETED_PREVIOUS, REVIEW_COMPLETE]) {
      expect(store.getDisposalCandidatesByShelf(sessionId)).toEqual({ totalCandidates: 0, shelves: [] })
    }
    expect(errorOf(() => store.getDisposalCandidatesByShelf(999))).toEqual([404, ERROR_CODE.SCAN_SESSION_NOT_FOUND])
    expect(errorOf(() => store.getDisposalCandidatesByShelf(Number.NaN))).toEqual([400, ERROR_CODE.INVALID_INPUT])
  })
})

describe('서가 등록과 배치', () => {
  const placement = { zone: '새 자료실', floorNo: 3, mapX: 60, mapY: 75, widthCm: 90, depthCm: 30, rotationDegree: 90 }

  it('첫 서가 등록 후 자료실과 배치도에서 조회되며 동일 코드 재등록은 거부한다', () => {
    const data = createSeedData()
    const store = storeOf({ ...data, shelves: [], books: [] })
    expect(store.getRooms()).toEqual([])
    const shelf = store.createShelf('L-01', placement)
    expect(store.getRooms()).toContainEqual({ zone: placement.zone, floorNo: 3, shelfCount: 1, hasOpenSession: false })
    expect(store.getShelves({ zone: placement.zone })).toEqual([shelf])
    expect(errorOf(() => store.createShelf('L-01', placement))).toEqual([409, 'SHELF_003'])
    expect(store.getShelves()).toHaveLength(1)
  })

  it('자료실과 배치를 함께 저장하며 서가 코드 충돌 시 둘 다 원복한다', () => {
    const store = storeOf()
    const change = (shelfCode: string) => ({ id: null, shelfCode, placement })
    expect(() => store.registerFloor(placement.zone, 3, [change('새-A'), change('A-01')])).toThrow()
    expect(store.listFloors().some((r) => r.zone === placement.zone)).toBe(false)
    const created = store.registerFloor(placement.zone, 3, [change('새-A'), change('새-B')])
    const [a, b] = store.getShelves({ zone: placement.zone })
    const room = { zone: '다른 이름', floorNo: 4 }
    const moved = { ...placement, ...room, mapX: 100 }
    expect(() => store.saveFloor(created, [{ ...change('A-01'), placement: moved }], room)).toThrow()
    expect(store.listFloors()).toContainEqual(created)
    const updated = store.saveFloor(created, [{ id: a.id, shelfCode: a.shelfCode, placement: moved }], room)
    expect(updated).toEqual({ ...created, ...room, revision: created.revision + 1 })
    expect(store.getShelf(a.id)).toMatchObject(moved)
    expect(store.getShelf(b.id)).toMatchObject({ ...room, mapX: placement.mapX })
    expect(store.listMapRooms()).toContainEqual({ id: created.id, ...room, latestSessionId: null, shelfSessions: {} })
  })

  it('위치 미등록 서가를 배치해도 기존 식별자와 도서 수는 유지된다', () => {
    const store = storeOf()
    const shelf = store.getShelves({ includeInactive: true }).find((s) => s.mapX === null)!
    const moved = store.placeShelf(shelf.id, placement)
    expect(moved).toEqual({ ...shelf, ...placement })
    expect(store.getShelf(shelf.id)).toEqual(moved)
  })
})

describe('층별 배치 저장', () => {
  it('빈 층을 유지하고, 여러 서가의 변경을 함께 적용한다', () => {
    const store = storeOf()
    const floor = store.registerFloor('층 배치 테스트', 2)
    expect(store.listFloors()).toContainEqual(floor)
    expect(store.getShelves({ zone: floor.zone })).toEqual([])
    const placement = { zone: floor.zone, floorNo: 2, mapX: 50, mapY: 50, widthCm: 90, depthCm: 30, rotationDegree: 0 }
    const change = (shelfCode: string) => ({ id: null, shelfCode, placement })
    expect(errorOf(() => store.saveFloor(floor, [change('NEW-A'), change('A-01')]))).toEqual([409, 'SHELF_003'])
    expect(store.getShelves({ zone: floor.zone })).toEqual([])
    const saved = store.saveFloor(floor, [change('NEW-A'), change('NEW-B')])
    expect(saved.revision).toBe(floor.revision + 1)
    expect(codes(store.getShelves({ zone: floor.zone }))).toEqual(['NEW-A', 'NEW-B'])
    expect(errorOf(() => store.saveFloor(floor, [change('NEW-C')]))).toEqual([409, 'COMMON_006'])
  })
})

describe('층 설정', () => {
  it('층 정보를 바꿔도 서가와 도서 연결은 유지하고 삭제 시 배치만 해제한다', () => {
    const store = storeOf()
    const shelf = store.getShelves().find((s) => s.bookCount > 0 && s.floorNo !== null)!
    const floor = store.listFloors().find((f) => f.zone === shelf.zone && f.floorNo === shelf.floorNo)!
    const renamed = store.updateFloor(floor, '이전한 자료실', 5)
    expect(store.getShelf(shelf.id)).toMatchObject({ zone: renamed.zone, floorNo: 5, mapX: shelf.mapX, bookCount: shelf.bookCount })
    expect(errorOf(() => store.deleteFloor(floor))).toEqual([409, 'COMMON_006'])
    store.deleteFloor(renamed)
    expect(store.getShelf(shelf.id)).toMatchObject({ zone: null, floorNo: null, mapX: null, mapY: null, bookCount: shelf.bookCount })
    expect(store.listFloors().some((f) => f.id === floor.id)).toBe(false)
    expect(store.registerFloor('다른 자료실', 5).id).not.toBe(floor.id)
  })
})
