import { describe, expect, it } from 'vitest'
import type { CatalogStatistics } from '@/types/bookCatalog'
import { roomLink, roomName, roomTicks, sortRooms } from './dashboardRooms'

const room = (zone: string | null, floorNo: number | null, count: number): CatalogStatistics['rooms'][number] =>
  ({ zone, floorNo, count, shelfCode: null, shelfId: null })

describe('도서 관리 자료실별 분포', () => {
  it('동명 자료실은 층별로 정렬하고 각각 해당 목록으로 연결한다', () => {
    const rooms = [room('자료실', 10, 15), room('자료실', 2, 3), room('과학실', null, 10)]
    const byName = sortRooms(rooms, 'name')
    expect(byName.map(r => r.count)).toEqual([10, 3, 15])
    expect(byName.map(r => decodeURIComponent(roomLink(r)))).toEqual([
      '/books/list?zone=과학실&floor=', '/books/list?zone=자료실&floor=2', '/books/list?zone=자료실&floor=10',
    ])
    expect(sortRooms(rooms, 'count').map(r => r.count)).toEqual([15, 10, 3])
    expect(rooms.map(r => r.count)).toEqual([15, 3, 10])
  })

  it('자료실 없는 서가와 미지정 도서도 따로 조회한다', () => {
    const unassigned = room(null, null, 7)
    const shelf = { ...unassigned, shelfId: 13, shelfCode: 'A-01' }
    expect([roomName(shelf), roomLink(shelf)]).toEqual(['A-01', '/books/list?shelf=13'])
    expect([roomName(unassigned), roomLink(unassigned)]).toEqual(['서가 미지정', '/books/list?shelf=none'])
  })

  it('정렬과 관계없이 최댓값을 포함하는 정수 눈금을 사용한다', () => {
    expect(roomTicks([room('가', 1, 7), room('나', 1, 133)])).toEqual([150, 100, 50, 0])
    expect(roomTicks([room('가', 1, 3)])).toEqual([3, 2, 1, 0])
    expect(roomTicks([])).toEqual([1, 0])
  })
})
