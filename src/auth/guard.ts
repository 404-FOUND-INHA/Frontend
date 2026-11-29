import { apiMode } from '@/config/env'
import { hasSeenOnboarding } from '@/utils/onboarding'
import { hasTokens } from './tokenStore'

/**
 * 하단 탭 화면(MainLayout)에 들어가기 전에 보낼 곳. 없으면 null.
 * 처음 방문이면 스플래시, http 모드에서 로그인하지 않았으면 로그인 화면이다(Backend API는 로그인이 필요하다).
 * mock 모드는 Backend 없이 화면을 볼 수 있도록 로그인을 요구하지 않는다.
 */
export function mainEntryRedirect(): '/splash' | '/login' | null {
  if (!hasSeenOnboarding()) return '/splash'
  if (apiMode() === 'http' && !hasTokens()) return '/login'
  return null
}
