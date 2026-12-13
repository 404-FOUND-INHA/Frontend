import { roomParams } from '@/pages/shelf/shelfPaths'
import type { CatalogStatistics } from '@/types/bookCatalog'

type Room = CatalogStatistics['rooms'][number]
export type RoomOrder = 'count' | 'name'

export function roomLink({ zone, floorNo, shelfId }: Room) {
  const params = zone ? roomParams({ zone, floorNo }) : new URLSearchParams({ shelf: String(shelfId ?? 'none') })
  return `/books/list?${params}`
}

export function roomName(room: Room) {
  return room.zone || (room.shelfCode ?? '서가 미지정')
}

export function sortRooms(rooms: readonly Room[], order: RoomOrder) {
  return rooms.toSorted((a, b) => {
    if (order === 'count' && a.count !== b.count) return b.count - a.count
    return roomName(a).localeCompare(roomName(b), 'ko', { numeric: true }) ||
      (a.floorNo ?? Number.MIN_SAFE_INTEGER) - (b.floorNo ?? Number.MIN_SAFE_INTEGER)
  })
}

// 권수는 정수 눈금으로만 표시하고 가장 큰 막대까지 4구간 이내로 맞춘다.
export function roomTicks(rooms: readonly Room[]) {
  const max = rooms.reduce((largest, room) => Math.max(largest, room.count), 1)
  const target = Math.ceil(max / 4)
  const unit = 10 ** Math.floor(Math.log10(target))
  const step = [1, 2, 2.5, 5, 10].map(n => n * unit).find(n => n >= target && Number.isInteger(n)) ?? target
  const intervals = Math.ceil(max / step)
  return Array.from({ length: intervals + 1 }, (_, i) => (intervals - i) * step)
}
