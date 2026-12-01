import { queryOptions, useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isRequestableId } from '@/hooks/scan/queryKeys'
import {
  getMisplacedActions,
  isMisplacedActionSupported,
  misplacedActionsKey,
  saveMisplacedAction,
  type MisplacedActionInput,
  type MisplacedActionRecord,
  type MisplacedActionTarget,
} from './misplacedActionApi'
import { findMovedRecord } from './misplacedRecords'

export const misplacedActionsQueryOptions = (sessionId: number) =>
  queryOptions({
    queryKey: misplacedActionsKey(sessionId),
    queryFn: () => getMisplacedActions(sessionId),
    enabled: isMisplacedActionSupported() && isRequestableId(sessionId),
    // 메모리의 기록이라 연결 상태와 관계없다.
    networkMode: 'always',
  })

/** 회차의 오배치 조치 기록. 받지 못한 동안은 빈 목록이라 어느 도서도 조치를 마친 것으로 보지 않는다. */
export function useMisplacedActions(sessionId: number): readonly MisplacedActionRecord[] {
  return useQuery(misplacedActionsQueryOptions(sessionId)).data ?? NO_RECORDS
}

const NO_RECORDS: readonly MisplacedActionRecord[] = []

/** 오배치 도서 한 건의 저장한 기록과 저장. 지원하지 않는 모드에서는 조회도 저장도 하지 않는다. */
export function useMisplacedAction(target: MisplacedActionTarget) {
  const queryClient = useQueryClient()
  const records = useQuery(misplacedActionsQueryOptions(target.sessionId))
  const mutationKey = [...misplacedActionsKey(target.sessionId), target.observationId]
  const mutation = useMutation({
    mutationKey,
    mutationFn: (input: MisplacedActionInput) => saveMisplacedAction(target, input),
    networkMode: 'always',
    retry: false,
    onSuccess: (saved) => {
      queryClient.setQueryData<MisplacedActionRecord[]>(misplacedActionsKey(target.sessionId), (previous = []) => [
        ...previous.filter(
          (record) =>
            findMovedRecord([record], {
              observationId: saved.observationId,
              bookId: saved.bookId,
              reviewId: saved.reviewId,
            }) === null,
        ),
        saved,
      ])
    },
  })
  const saving = useIsMutating({ mutationKey, exact: true }) > 0
  return {
    supported: isMisplacedActionSupported(),
    /** 저장한 기록. 없으면 null, 아직 받지 못했으면 undefined */
    record: records.data && findMovedRecord(records.data, target),
    saving,
    failed: mutation.isError,
    saved: mutation.isSuccess,
    reset: mutation.reset,
    /** 저장 중이면 다시 보내지 않는다. */
    save: (input: MisplacedActionInput) => {
      if (queryClient.isMutating({ mutationKey, exact: true }) === 0) mutation.mutate(input)
    },
  }
}
