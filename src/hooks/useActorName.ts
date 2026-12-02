import { useQuery } from '@tanstack/react-query'
import { apiMode } from '@/config/env'
import { scanMeQueryOptions, useAuthSessionKey } from '@/hooks/scan/authSession'
import { SEED_LIBRARIAN } from '@/mocks/scan/seedReview'

/**
 * 조치 기록의 조치자. 소재불명·폐기 조치 응답에는 사용자 ID만 있어, 지금 로그인한 사용자면 이름을 쓰고 아니면 ID로
 * 알린다. 다른 사용자의 이름을 만들지 않는다.
 */
export function useActorName(userId: number | null): string {
  const http = apiMode() === 'http'
  const session = useAuthSessionKey()
  const me = useQuery({ ...scanMeQueryOptions(session), enabled: http && session !== null })
  if (userId === null) return '확인 불가'
  const known = http ? me.data : SEED_LIBRARIAN
  return known?.id === userId ? known.name : `사용자 ID ${userId}`
}
