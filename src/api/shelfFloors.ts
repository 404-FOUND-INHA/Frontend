import { apiMode } from '@/config/env'
import { getScanStore } from '@/mocks/scan/store'
import type { FloorChange, MapRoom, ShelfFloor, ShelfResponse } from '@/types/scan/shelf'
import { SESSION_POLL_INTERVAL } from '@/hooks/scan/useScanSession'
import { queryOptions } from '@tanstack/react-query'
import { isRejected } from './outcome'
import { scanKeys } from '@/hooks/scan/queryKeys'
import { request } from './client'

export const floorListOptions = {
  queryKey: ['shelfFloors'] as const,
  queryFn: async (): Promise<ShelfFloor[]> => apiMode() === 'http'
    ? request({ url: '/api/shelf-floors' }) : getScanStore().listFloors(),
}

export const mapRoomsOptions = queryOptions({
  queryKey: [...scanKeys.rooms(), 'map'] as const,
  staleTime: 0,
  refetchInterval: (query) => apiMode() === 'http' && !isRejected(query.state.error) ? SESSION_POLL_INTERVAL : false,
  queryFn: async (): Promise<MapRoom[]> => apiMode() === 'http'
    ? request({ url: '/api/shelf-floors/rooms' }) : getScanStore().listMapRooms(),
})

export function floorLayoutOptions(id: number) {
  return {
    queryKey: [...floorListOptions.queryKey, id] as const,
    queryFn: async (): Promise<{ floor: ShelfFloor; shelves: ShelfResponse[] }> => {
      if (apiMode() === 'http') return request({ url: `/api/shelf-floors/${id}/layout` })
      const store = getScanStore()
      const floor = store.listFloors().find((f) => f.id === id)
      if (!floor) throw new Error('등록된 자료실을 찾을 수 없습니다.')
      const shelves = store.getShelves({ zone: floor.zone, includeInactive: true }).filter((s) => s.floorNo === floor.floorNo)
      return { floor, shelves }
    },
  }
}

export async function registerFloor(zone: string, floorNo: number, changes: FloorChange[]): Promise<ShelfFloor> {
  if (apiMode() === 'http') return request({ method: 'POST', url: '/api/shelf-floors', data: { zone, floorNo, changes } })
  return getScanStore().registerFloor(zone, floorNo, changes)
}

export async function saveFloorLayout(floor: ShelfFloor, changes: FloorChange[], room: Pick<ShelfFloor, 'zone' | 'floorNo'>): Promise<ShelfFloor> {
  if (apiMode() === 'http') return request({
    method: 'PATCH', url: `/api/shelf-floors/${floor.id}/layout`, data: { revision: floor.revision, changes, ...room },
  })
  return getScanStore().saveFloor(floor, changes, room)
}

export async function deleteFloor(floor: ShelfFloor): Promise<void> {
  if (apiMode() === 'http') return request({
    method: 'DELETE', url: `/api/shelf-floors/${floor.id}`, params: { revision: floor.revision },
  })
  getScanStore().deleteFloor(floor)
}
