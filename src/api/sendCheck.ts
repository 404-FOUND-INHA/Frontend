import type { AxiosRequestTransformer } from 'axios'
import { apiClient } from './client'
import type { SendCheck } from './scanSessions'

/**
 * 전송할 때마다 확인하는 transformRequest. 요청 interceptor(인증 헤더)가 끝난 뒤, 전송과 같은 실행 흐름에서 불린다.
 * 공통 클라이언트가 401 재발급 뒤 같은 요청 설정으로 다시 보낼 때도 불리므로, 그 사이 로그인이 바뀌면 재전송을 막는다.
 * 공통 인증 코드는 바꾸지 않으며, 이 확인을 붙인 요청만 보호한다.
 */
export function checkedOnEverySend(check: SendCheck): AxiosRequestTransformer[] {
  const verify: AxiosRequestTransformer = (data, headers) => {
    const authorization = headers.get('Authorization')
    check(typeof authorization === 'string' ? authorization : undefined)
    return data
  }
  return [verify, ...[apiClient.defaults.transformRequest ?? []].flat()]
}

/** 확인이 있으면 요청 설정에 붙인다. */
export const withSendCheck = (check: SendCheck | undefined) =>
  check ? { transformRequest: checkedOnEverySend(check) } : {}
