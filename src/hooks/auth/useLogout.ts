import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { logout } from '@/api/auth'
import { clearTokens } from '@/auth/tokenStore'

/**
 * 로그아웃: 서버 세션을 폐기하고, 이 기기의 토큰과 캐시를 지운 뒤 로그인 화면으로 간다.
 * 서버 요청이 실패해도(네트워크 오류, 이미 만료) 이 기기에서는 로그아웃한다.
 */
export function useLogout() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [pending, setPending] = useState(false)

  const run = async () => {
    if (pending) return
    setPending(true)
    try {
      await logout()
    } catch {
      // 서버 세션은 만료되면 사라지므로 여기서는 무시한다.
    }
    clearTokens()
    queryClient.clear()
    navigate('/login', { replace: true })
  }

  return { logout: run, pending }
}
