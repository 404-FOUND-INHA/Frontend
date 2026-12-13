import { describe, expect, it } from 'vitest'
import { getScanStore } from '@/mocks/scan/store'
import { reviewWalk } from './reviewWalk'
import { layoutRoom, ROOM_HEIGHT, ROOM_WIDTH } from './roomPixels'

const shelf = {
  ...getScanStore().getShelves()[0],
  id: 1,
  shelfCode: 'E-01',
  zone: '참고열람실',
  floorNo: 2,
  active: true,
  mapX: 20,
  mapY: 40,
  widthCm: 90,
  depthCm: 30,
  rotationDegree: 0,
}

describe('점검 회차 픽셀 배치도', () => {
  it('해당 자료실과 층의 활성 서가만 배치하고 좌표가 없으면 위치를 만들지 않는다', () => {
    const excluded = [
      { ...shelf, id: 2, active: false },
      { ...shelf, id: 3, floorNo: 3 },
      { ...shelf, id: 4, zone: '다른 자료실' },
      { ...shelf, id: 5, mapY: null },
    ]
    expect(layoutRoom(excluded, shelf.zone, 2)).toBeUndefined()
    const layout = layoutRoom([shelf, ...excluded], shelf.zone, 2)!
    expect(layout.anchors.map((a) => a.id)).toEqual([shelf.id])
  })

  it('회전과 상대 위치를 반영하고 알림은 각 서가 위에 둔다', () => {
    const rotated = { ...shelf, id: 2, shelfCode: 'E-02', rotationDegree: 90, mapX: 320 }
    const layout = layoutRoom([shelf, rotated], shelf.zone, 2)!
    const [first, second] = layout.shelves
    expect(second.center.x).toBeGreaterThan(first.center.x)
    expect(second.center.y).toBeGreaterThan(first.center.y)
    expect(second.corners[1].x).toBeLessThan(second.corners[0].x)
    for (const item of layout.shelves) {
      const anchor = layout.anchors.find((a) => a.id === item.id)!
      expect((anchor.x * ROOM_WIDTH) / 100).toBeCloseTo(item.center.x)
      expect((anchor.y * ROOM_HEIGHT) / 100).toBeLessThan(item.center.y)
      expect(anchor.y).toBeGreaterThan(0)
    }
  })
})

describe('사서 검토 동선', () => {
  const second = { ...shelf, id: 2, shelfCode: 'E-02', mapX: 210, rotationDegree: 90 }
  const layout = layoutRoom([shelf, second], shelf.zone, shelf.floorNo)!

  it('알림을 모두 처리했거나 좌표 없는 서가에만 알림이 남으면 이동하지 않는다', () => {
    expect(reviewWalk(layout, [])).toEqual([])
    expect(reviewWalk(layout, [99])).toEqual([])
  })

  it('한 서가에만 알림이 있으면 그 서가 앞에서 왕복한다', () => {
    const route = reviewWalk(layout, [1, 99])
    const target = layout.shelves.find((item) => item.id === 1)!
    const stops = route.filter((p) => p.shelfId !== undefined)
    expect(stops.map((p) => p.shelfId)).toEqual([1, 1])
    expect(stops[0].x).toBeLessThan(target.center.x)
    expect(stops[1].x).toBeGreaterThan(target.center.x)
    expect(stops.every((p) => p.y > target.center.y)).toBe(true)
  })

  it('서가를 재배치하면 알림을 같은 서가 ID의 새 위치로 따라간다', () => {
    const moved = layoutRoom([{ ...shelf, mapX: 430 }, second], shelf.zone, shelf.floorNo)!
    expect(reviewWalk(moved, [1])[0].x).toBeGreaterThan(reviewWalk(layout, [1])[0].x)
  })

  it.each([0, 30, 45, 90, 135])(
    '알림이 남은 서가만 방문하고 중간의 %i도 회전한 서가를 피해 걷는다',
    (rotationDegree) => {
      const middle = { ...shelf, id: 3, shelfCode: 'E-03', mapX: 115, mapY: 150, rotationDegree }
      const room = layoutRoom([shelf, middle, second], shelf.zone, shelf.floorNo)!
      const route = reviewWalk(room, [2, 1])
      expect(route.filter((p) => p.shelfId !== undefined).map((p) => p.shelfId)).toEqual([1, 2])

      // 화면에 그린 서가의 네 변으로 발 위치가 바닥 면 안에 들어가는지 확인한다.
      const crossesShelf = route.slice(1).some((end, i) => {
        const start = route[i]
        const steps = Math.ceil(Math.hypot(end.x - start.x, end.y - start.y))
        for (let j = 0; j <= steps; j++) {
          const x = start.x + ((end.x - start.x) * j) / steps
          const y = start.y + ((end.y - start.y) * j) / steps
          for (const { corners } of room.shelves) {
            const inside = corners.every((a, k) => {
              const b = corners[(k + 1) % 4]
              return (b.x - a.x) * (y - a.y) >= (b.y - a.y) * (x - a.x)
            })
            if (inside) return true
          }
        }
        return false
      })
      expect(crossesShelf).toBe(false)
    },
  )
})
