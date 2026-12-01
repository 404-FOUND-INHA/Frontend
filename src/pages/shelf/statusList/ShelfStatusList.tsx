import { useAllDisposalCandidates } from '@/hooks/scan/useAllDisposalCandidates'
import {
  buildShelfMapModel,
  toSource,
  type ShelfMapModel,
  type ShelfMapSources,
  type ShelfMarker,
} from '../shelfMapModel'
import { useShelfObservationSources } from '../useShelfObservationSources'
import StatusListSheet from './StatusListSheet'
import { buildStatusList, statusListShelfIds } from './statusListModel'

interface ShelfStatusListProps {
  marker: ShelfMarker
  roomName: string
  /** 기준 회차. 없거나 정하지 못했으면 NaN */
  sessionId: number
  /** 배치도를 만든 것과 같은 조회 결과와 층 */
  sources: ShelfMapSources
  floorNo?: number | null
  model: Extract<ShelfMapModel, { kind: 'map' }>
  detailPath: (shelfId: number) => string
  /** 배치도의 실패한 조회를 다시 요청한다. */
  retryRound: () => void
  /** 서로 맞지 않는 집계 조회를 다시 요청한다. */
  refetchNormalSources: () => void
  onClose: () => void
}

/** 상태 목록을 연 동안에만 그 상태에 필요한 조회를 더 한다. 받아 둔 조회는 배치도·서가 상세와 함께 쓴다. */
export default function ShelfStatusList({
  marker,
  roomName,
  sessionId,
  sources,
  floorNo,
  model,
  detailPath,
  retryRound,
  refetchNormalSources,
  onClose,
}: ShelfStatusListProps) {
  const observed = useShelfObservationSources(sessionId, statusListShelfIds(model, marker), [])
  // 후보가 있을 때만 등록번호를 조회한다.
  const needsRegistration =
    marker === 'disposal' && sources.disposal.status === 'ready' && sources.disposal.data.totalCandidates > 0
  const registrationQuery = useAllDisposalCandidates(needsRegistration ? sessionId : Number.NaN)
  const merged = { ...sources, observations: new Map([...sources.observations, ...observed.sources]) }
  const rebuilt = buildShelfMapModel(merged, floorNo)
  const list = buildStatusList(
    rebuilt.kind === 'map' ? rebuilt : model,
    merged,
    marker,
    toSource(registrationQuery),
  )

  return (
    <StatusListSheet
      marker={marker}
      roomName={roomName}
      list={list}
      registrationFailed={needsRegistration && registrationQuery.isError}
      detailPath={detailPath}
      onClose={onClose}
      onRetry={() => {
        retryRound()
        observed.retryFailed()
        if (needsRegistration && registrationQuery.isError) void registrationQuery.refetch({ cancelRefetch: false })
        // 조회는 성공했지만 건수와 맞지 않는 서가는 성공한 조회까지 다시 받는다.
        if (list.state === 'list' && list.failedShelves.length > 0) {
          refetchNormalSources()
          observed.refetchShelves(list.failedShelves.map((shelf) => shelf.shelfId))
        }
      }}
    />
  )
}
