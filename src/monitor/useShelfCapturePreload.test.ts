import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as api from '@/api/shelfCapture'
import { shelfCaptureOptions } from '@/hooks/scan/useShelfCapture'
import { createSeedData } from '@/mocks/scan/seed'
import { createScanStore } from '@/mocks/scan/store'
import { capturedShelf, continuesCapture } from './useShelfCapturePreload'

const analysis = createScanStore(createSeedData()).getAnalysis(2)
const observed = analysis.shelves.find(s => s.counts.total > 0)!
const target = { auth: 'reader', sessionId: 7, shelfId: 15, from: '/scan/7' }
const options = () => shelfCaptureOptions(target.auth, target.sessionId, target.shelfId)

afterEach(() => {
  vi.restoreAllMocks()
})

describe('서가 사진 사전 로딩', () => {
  it('촬영을 마친 한 서가만 고르고 다른 서가의 대기 상태는 무시한다', () => {
    const waiting = { ...observed, shelfId: 202, scanStatus: 'WAITING' as const }
    const empty = { ...observed, shelfId: 203, counts: { ...observed.counts, total: 0 } }
    expect(capturedShelf()).toBeUndefined()
    expect(capturedShelf({ ...analysis, shelves: [waiting, empty] })).toBeUndefined()
    expect(capturedShelf({ ...analysis, shelves: [waiting, observed, empty] })).toBe(observed.shelfId)
    expect(capturedShelf({ ...analysis, shelves: [observed, { ...observed, shelfId: 204 }] })).toBeUndefined()
  })

  it('같은 회차의 배치도 및 두 상세 경로에서만 이어받는다', () => {
    expect(continuesCapture(target, '/scan/7/shelf-map', '')).toBe(true)
    expect(continuesCapture(target, '/scan/7/shelf-map/15', '')).toBe(true)
    expect(continuesCapture(target, '/shelf/15', '?session=7')).toBe(true)
    expect(continuesCapture(target, '/shelf/15', '?session=70')).toBe(false)
    expect(continuesCapture(target, '/scan/7/shelf-map/16', '')).toBe(false)
    expect(continuesCapture(target, '/books', '')).toBe(false)
  })

  it('로그인·회차·서가가 다르면 같은 사진을 쓰지 않는다', () => {
    const key = options().queryKey
    expect(shelfCaptureOptions('other', 7, 15).queryKey).not.toEqual(key)
    expect(shelfCaptureOptions('reader', 8, 15).queryKey).not.toEqual(key)
    expect(shelfCaptureOptions('reader', 7, 16).queryKey).not.toEqual(key)
    expect(shelfCaptureOptions('reader', NaN, 15).enabled).toBe(false)
    expect(shelfCaptureOptions('reader', 7, 0).enabled).toBe(false)
  })

  it('다운로드 중 진입과 완료 후 진입 모두 한 번만 요청하고, 구독 종료 후에는 보관하지 않는다', async () => {
    const client = new QueryClient()
    const photo = { image: new Blob(['photo']), width: 10, height: 10, spines: [] }
    const request = vi.spyOn(api, 'getShelfCapture').mockResolvedValue(photo)
    const release = new QueryObserver(client, options()).subscribe(() => {})
    try {
      expect(request).toHaveBeenCalledOnce()
      expect(await client.fetchQuery(options())).toBe(photo)
      expect(await client.fetchQuery(options())).toBe(photo)
      expect(request).toHaveBeenCalledOnce()
      expect(options().gcTime).toBe(0)
    } finally {
      release()
    }
    await vi.waitFor(() => expect(client.getQueryData(options().queryKey)).toBeUndefined())
  })
})
