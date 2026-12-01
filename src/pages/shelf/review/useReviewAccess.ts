import { useAllScanReviews } from '@/hooks/scan/useAllScanReviews'
import { useScanPermission } from '@/hooks/scan/useScanPermission'
import { useScanSession } from '@/hooks/scan/useScanSession'
import type { MapBasis } from '../useShelfRoundData'
import { reviewAccessOf, type ReviewAccess } from './reviewView'

export interface ReviewAccessState {
  access: ReviewAccess
  busy: boolean
  retry: () => void
}

/**
 * 이 회차를 지금 검토할 수 있는가. 검토 중인 회차만 상세와 검토 결과를 확인한다. 화면에 보일 기능을 정하는 값이며,
 * 요청을 보내기 직전의 확인(mutationGuard)과 Backend의 검사를 대신하지 않는다.
 */
export function useReviewAccess(basis: MapBasis): ReviewAccessState {
  const basisSession = basis.status === 'ready' ? basis.session : null
  const id = basisSession?.status === 'REVIEW' ? basisSession.id : Number.NaN
  const session = useScanSession(id)
  const reviews = useAllScanReviews(id)
  const permission = useScanPermission()
  const access = reviewAccessOf({
    sessionStatus: basisSession?.status === 'REVIEW' ? (session.data?.status ?? 'REVIEW') : (basisSession?.status ?? null),
    sessionFailed: session.data === undefined || session.isError,
    permission: permission.permission,
    reviewsReady: reviews.isSuccess,
    reviewsFetching: reviews.isFetching,
  })
  return {
    access,
    busy: access === 'permissionFailed' ? permission.busy : session.isFetching || reviews.isFetching,
    retry: () => {
      if (access === 'permissionFailed') return permission.retry()
      void session.refetch({ cancelRefetch: false })
      void reviews.refetch({ cancelRefetch: false })
    },
  }
}
