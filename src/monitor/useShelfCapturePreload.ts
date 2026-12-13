import { useQueries } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import { useLocation, useOutletContext } from 'react-router-dom'
import { useAuthSessionKey } from '@/hooks/scan/authSession'
import { isRequestableId } from '@/hooks/scan/queryKeys'
import { shelfCaptureOptions } from '@/hooks/scan/useShelfCapture'
import { scanPaths } from '@/pages/scan/scanPaths'
import { shelfPaths } from '@/pages/shelf/shelfPaths'
import type { ScanAnalysisResponse } from '@/types/scan/analysis'

// 촬영 회차에는 사진 한 장만 있다. 여러 서가에 관측이 있으면 사용자가 서가를 고를 때까지 기다린다.
export function capturedShelf(analysis?: ScanAnalysisResponse) {
  const observed = analysis?.shelves.filter(s => s.scanStatus === 'RESULT_RECEIVED' && s.counts.total > 0)
  return observed?.length === 1 ? observed[0].shelfId : undefined
}

type Target = { sessionId: number; shelfId: number; from: string; auth: string | null }
type Preload = (sessionId: number, shelfId?: number) => void

/** 회차 상세와 두 배치도에서 사진 한 장만 요청한다. 선택 해제 시 요청도 해제한다. */
export function usePreloadShelfCapture(sessionId: number, shelfId?: number) {
  const preload = useOutletContext<Preload | null>()
  useEffect(() => preload?.(sessionId, shelfId), [preload, sessionId, shelfId])
}

export function continuesCapture(target: Target, pathname: string, search: string) {
  const { from, sessionId, shelfId } = target
  return pathname === from ||
    (from === scanPaths.detail(sessionId) && pathname === scanPaths.shelfMap(sessionId)) ||
    pathname + search === shelfPaths.detail(shelfId, sessionId) ||
    pathname === shelfPaths.sessionDetail(sessionId, shelfId)
}

/** 페이지가 교체되는 동안에도 상세 화면과 같은 쿼리를 구독한다. 이 흐름을 벗어나면 gcTime: 0으로 해제된다. */
export function useShelfCapturePreloader(monitor: boolean): Preload {
  const { pathname, search } = useLocation()
  const auth = useAuthSessionKey()
  const [target, setTarget] = useState<Target | null>(null)
  const active = monitor && target && target.auth === auth && continuesCapture(target, pathname, search)
  if (target && !active) setTarget(null)
  const queries = active ? [shelfCaptureOptions(auth, target.sessionId, target.shelfId)] : []
  useQueries({ queries })

  return useCallback((sessionId: number, shelfId?: number) => {
    setTarget(monitor && shelfId !== undefined && isRequestableId(shelfId) && isRequestableId(sessionId)
      ? { sessionId, shelfId, from: pathname, auth } : null)
  }, [auth, monitor, pathname])
}
