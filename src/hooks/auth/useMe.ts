import { queryOptions, useQuery } from '@tanstack/react-query'
import { getMe } from '@/api/auth'

export const meQueryOptions = () =>
  queryOptions({
    queryKey: ['auth', 'me'] as const,
    queryFn: getMe,
  })

/** 로그인한 사용자(역할, 담당 자료실 등) */
export function useMe() {
  return useQuery(meQueryOptions())
}
