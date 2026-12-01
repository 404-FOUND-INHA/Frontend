import { apiMode } from '@/config/env'
import { getScanStore } from '@/mocks/scan/store'
import type { FloorChange, ShelfFloor, ShelfResponse } from '@/types/scan/shelf'
import { request } from './client'

export const floorListOptions = {
  queryKey: ['shelfFloors'] as const,
  queryFn: async (): Promise<ShelfFloor[]> => apiMode() === 'http'
    ? request({ url: '/api/shelf-floors' }) : getScanStore().listFloors(),
}

export function floorLayoutOptions(id: number) {
  return {
    queryKey: [...floorListOptions.queryKey, id] as const,
    queryFn: async (): Promise<{ floor: ShelfFloor; shelves: ShelfResponse[] }> => {
      if (apiMode() === 'http') return request({ url: `/api/shelf-floors/${id}/layout` })
      const store = getScanStore()
      const floor = store.listFloors().find((f) => f.id === id)
      if (!floor) throw new Error('등록된 층을 찾을 수 없습니다.')
      const shelves = store.getShelves({ zone: floor.zone, includeInactive: true }).filter((s) => s.floorNo === floor.floorNo)
      return { floor, shelves }
    },
  }
}

export async function registerFloor(zone: string, floorNo: number): Promise<ShelfFloor> {
  if (apiMode() === 'http') return request({ method: 'POST', url: '/api/shelf-floors', data: { zone, floorNo } })
  return getScanStore().registerFloor(zone, floorNo)
}

export async function saveFloorLayout(floor: ShelfFloor, changes: FloorChange[]): Promise<ShelfFloor> {
  if (apiMode() === 'http') return request({
    method: 'PATCH', url: `/api/shelf-floors/${floor.id}/layout`, data: { revision: floor.revision, changes },
  })
  return getScanStore().saveFloor(floor, changes)
}
