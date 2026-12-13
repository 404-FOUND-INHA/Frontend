import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearTokens, saveTokens } from '@/auth/tokenStore'
import { fakeAdapter, ok } from '@/test/fakeAdapter'
import { apiClient } from './client'
import { getShelfCapture } from './shelfCapture'

const adapter = apiClient.defaults.adapter
const url = '/api/scan-sessions/7/shelves/15/capture'
const read = () => getShelfCapture(7, 15, new AbortController().signal)
const geometry = {
  width: 1920, height: 1080,
  spines: [{ observationId: 51, bbox: { left: 30, top: 10, right: 90, bottom: 100 } }],
}

beforeEach(() => {
  vi.stubEnv('VITE_API_MODE', 'http')
  saveTokens({ accessToken: 'capture-test', refreshToken: 'refresh' }, false)
})

afterEach(() => {
  apiClient.defaults.adapter = adapter
  vi.unstubAllEnvs()
  clearTokens()
})

describe('서가 촬영 자료', () => {
  it('같은 회차·서가의 윤곽선과 사진을 모두 인증해서 요청한다', async () => {
    const image = new Blob(['test'], { type: 'image/jpeg' })
    const http = fakeAdapter(req => req.url === url ? ok(geometry) : { status: 200, data: image })
    apiClient.defaults.adapter = http.adapter
    const capture = await read()
    expect(capture?.image).toBe(image)
    expect(capture?.spines).toEqual(geometry.spines)
    expect(http.requests.map(r => [r.url, r.authorization])).toEqual([
      [url, 'Bearer capture-test'], [url + '/image', 'Bearer capture-test'],
    ])
  })

  it('사진이 없는 회차에는 원본을 요청하지 않는다', async () => {
    const http = fakeAdapter(() => ({ status: 204 }))
    apiClient.defaults.adapter = http.adapter
    expect(await read()).toBeNull()
    expect(http.requests).toHaveLength(1)
  })

  it('원본 조회 실패 시 다른 사진으로 대체하지 않는다', async () => {
    const http = fakeAdapter(req => req.url === url ? ok(geometry) : { status: 404 })
    apiClient.defaults.adapter = http.adapter
    await expect(read()).rejects.toMatchObject({ response: { status: 404 } })
    expect(http.requests).toHaveLength(2)
  })
})
