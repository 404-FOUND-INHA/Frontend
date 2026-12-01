import { queryOptions, useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  getMisplacedAction,
  isMisplacedActionSupported,
  misplacedActionKey,
  saveMisplacedAction,
  type MisplacedActionInput,
  type MisplacedActionTarget,
} from './misplacedActionApi'

export const misplacedActionQueryOptions = (target: MisplacedActionTarget) =>
  queryOptions({
    queryKey: misplacedActionKey(target),
    queryFn: () => getMisplacedAction(target),
    enabled: isMisplacedActionSupported(),
    // 메모리의 기록이라 연결 상태와 관계없다.
    networkMode: 'always',
  })

/** 오배치 조치의 저장한 기록과 저장. 지원하지 않는 모드에서는 조회도 저장도 하지 않는다. */
export function useMisplacedAction(target: MisplacedActionTarget) {
  const queryClient = useQueryClient()
  const record = useQuery(misplacedActionQueryOptions(target))
  const mutationKey = misplacedActionKey(target)
  const mutation = useMutation({
    mutationKey,
    mutationFn: (input: MisplacedActionInput) => saveMisplacedAction(target, input),
    networkMode: 'always',
    retry: false,
    onSuccess: (saved) => queryClient.setQueryData(mutationKey, saved),
  })
  const saving = useIsMutating({ mutationKey, exact: true }) > 0
  return {
    supported: isMisplacedActionSupported(),
    record: record.data,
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
