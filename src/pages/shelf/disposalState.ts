import type { DisposalDecisionResponse } from '@/types/disposal/decision'
import type { Source } from './shelfMapModel'

// 폐기 검토 후보의 지금 관리 상태(순수 함수). 평가 결과(후보 목록)는 바꾸지 않고 사서의 조치를 겹쳐 본다.

/**
 * pending: 조치 전(이전의 조치 보류 포함). selected: 폐기 대상으로 선정(제적은 아니다). kept: 유지.
 * unknown: 조치를 조회하지 못해 알 수 없다.
 */
export type DisposalState = 'pending' | 'selected' | 'kept' | 'unknown'

/** 회차의 도서별 결정. 'unknown'이면 조회하지 못했다. */
export type DisposalDecisions = ReadonlyMap<number, 'DISPOSE' | 'KEEP'> | 'unknown'

export function disposalDecisionsOf(source: Source<readonly DisposalDecisionResponse[]> | undefined): DisposalDecisions {
  if (!source || source.status === 'notProduced') return new Map()
  if (source.status !== 'ready') return 'unknown'
  return new Map(
    source.data.flatMap((d) => (d.decision === 'HOLD' ? [] : [[d.bookId, d.decision] as const])),
  )
}

export function disposalStateOf(bookId: number, decisions: DisposalDecisions): DisposalState {
  if (decisions === 'unknown') return 'unknown'
  const decision = decisions.get(bookId)
  return decision === 'DISPOSE' ? 'selected' : decision === 'KEEP' ? 'kept' : 'pending'
}
