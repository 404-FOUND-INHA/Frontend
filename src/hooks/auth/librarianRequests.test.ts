import { MutationObserver, QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ERROR_CODE, isApiError } from '@/api/ApiError'
import { resetLibrarianRequestStore } from '@/mocks/auth/librarianRequestStore'
import type { UserResponse } from '@/types/auth'
import { librarianRequestsQueryOptions, reviewLibrarianRequestMutationOptions, userKeys, type ReviewVariables } from './librarianRequests'

let client: QueryClient

beforeEach(() => {
  resetLibrarianRequestStore()
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

afterEach(() => client.clear())

const review = (variables: ReviewVariables) =>
  new MutationObserver(client, reviewLibrarianRequestMutationOptions(client)).mutate(variables)

const cachedIds = () => client.getQueryData<UserResponse[]>(userKeys.librarianRequests())?.map((u) => u.id)

describe('사서 권한 신청 Query', () => {
  it('대기 중인 신청을 조회한다', async () => {
    const list = await client.fetchQuery(librarianRequestsQueryOptions())
    expect(list.map((u) => u.id)).toEqual([11, 12])
  })

  it('처리하면 목록 캐시에서 바로 빠지고 다시 조회해도 같다', async () => {
    await client.fetchQuery(librarianRequestsQueryOptions())
    const user = await review({ userId: 11, decision: 'APPROVE' })
    expect(user.role).toBe('LIBRARIAN')
    expect(cachedIds()).toEqual([12])
    await client.refetchQueries({ queryKey: userKeys.librarianRequests() })
    expect(cachedIds()).toEqual([12])
  })

  it('이미 처리된 신청이면 오류를 그대로 던지고 목록을 새로 맞춘다', async () => {
    await client.fetchQuery(librarianRequestsQueryOptions())
    await review({ userId: 11, decision: 'REJECT' })
    // 다른 사서가 먼저 처리한 것처럼 캐시에만 다시 넣는다.
    client.setQueryData<UserResponse[]>(userKeys.librarianRequests(), (list) => [{ ...list![0], id: 11 }, ...list!])
    const error = await review({ userId: 11, decision: 'APPROVE' }).catch((e: unknown) => e)
    expect(isApiError(error) && error.code).toBe(ERROR_CODE.LIBRARIAN_REQUEST_NOT_PENDING)
    await client.refetchQueries({ queryKey: userKeys.librarianRequests() })
    expect(cachedIds()).toEqual([12])
  })
})
