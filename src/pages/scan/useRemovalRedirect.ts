import { useLayoutEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { watchSessionRemoval } from '@/hooks/scan/useDeleteScanSession'
import { removedState } from './scanDeleteView'
import { scanPaths } from './scanPaths'

/**
 * 지금 보고 있는 회차가 삭제(또는 없는 것으로 확인)되면 목록으로 옮긴다. 삭제로 인한 이동은 여기서만 한다.
 * 회차를 읽지 못하는 상태(불러오는 중 등)에서도 동작해야 하므로 화면(페이지)에서 호출한다.
 */
export function useRemovalRedirect(sessionId: number | null): void {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  // layout effect: 화면이 그려지는 것과 같은 때에 지켜보기 시작해 그 사이의 완료를 놓치지 않는다.
  useLayoutEffect(() => {
    if (sessionId === null) return
    return watchSessionRemoval(queryClient, sessionId, (removed) => {
      // flushSync: 이 화면을 바로 내려, 지운 회차의 조회가 다시 만들어지지 않게 한다.
      void navigate(scanPaths.list, { replace: true, state: removedState(removed), flushSync: true })
    })
  }, [queryClient, sessionId, navigate])
}
