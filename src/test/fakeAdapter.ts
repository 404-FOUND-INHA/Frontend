import type { AxiosAdapter, AxiosResponse, InternalAxiosRequestConfig } from 'axios'
import { AxiosError } from 'axios'

// HTTP 계층 테스트용 가짜 axios adapter. 실제 서버 없이 요청을 기록하고 정한 응답을 돌려준다.

export interface FakeReply {
  status: number
  data?: unknown
}

export interface RecordedRequest {
  method: string
  url: string
  params: unknown
  data: unknown
  authorization: string | undefined
  /** 실제로 보낼 쿼리 문자열(paramsSerializer 적용) */
  query: string
}

export function fakeAdapter(handler: (req: RecordedRequest) => FakeReply | Error) {
  const requests: RecordedRequest[] = []
  const adapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
    const full = new URL(axiosUri(config), 'http://test.local')
    const req: RecordedRequest = {
      method: (config.method ?? 'get').toUpperCase(),
      url: config.url ?? '',
      params: config.params,
      data: typeof config.data === 'string' ? JSON.parse(config.data) : config.data,
      authorization: config.headers?.get?.('Authorization')?.toString(),
      query: full.search,
    }
    requests.push(req)
    const reply = handler(req)
    if (reply instanceof Error) throw new AxiosError(reply.message, 'ERR_NETWORK', config)
    const response: AxiosResponse = { data: reply.data, status: reply.status, statusText: '', headers: {}, config }
    if (reply.status >= 400) {
      throw new AxiosError('fail', 'ERR_BAD_RESPONSE', config, undefined, response)
    }
    return response
  }
  return { adapter, requests }
}

function axiosUri(config: InternalAxiosRequestConfig): string {
  const serializer = config.paramsSerializer
  const params = config.params ? new URLSearchParams() : null
  if (params && config.params) {
    for (const [key, value] of Object.entries(config.params as Record<string, unknown>)) {
      if (value === undefined) continue
      const values = Array.isArray(value) ? value : [value]
      // indexes: null 이면 key=a&key=b, 아니면 key[]=a
      const name = Array.isArray(value) && !(serializer && 'indexes' in serializer && serializer.indexes === null) ? `${key}[]` : key
      for (const v of values) params.append(name, String(v))
    }
  }
  const query = params?.toString()
  return `${config.url ?? ''}${query ? `?${query}` : ''}`
}

export const ok = (data: unknown): FakeReply => ({ status: 200, data: { success: true, data } })
export const fail = (status: number, code: string, message = 'x'): FakeReply => ({
  status,
  data: { code, message, errors: [] },
})
