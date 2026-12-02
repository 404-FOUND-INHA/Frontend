import type { MisplacementDecision } from '@/types/scan/misplacement'
import type { Source } from '../../shelfMapModel'

// 오배치 조치 기록이 지금의 관측에 해당하는지 판단한다(순수 함수). 유효한 이동 완료인지는 Backend의 effective가 정한다.

/** 회차의 조치 기록. 'unknown'이면 조회하지 못해 어느 오배치를 이동했는지 모른다. */
export type Relocations = readonly MisplacementDecision[] | 'unknown'

export function relocationsOf(source: Source<readonly MisplacementDecision[]> | undefined): Relocations {
  if (!source || source.status === 'notProduced') return []
  return source.status === 'ready' ? source.data : 'unknown'
}

/**
 * 이 관측의 지금 오배치 도서에 대한 유효한 이동 완료 기록. 받아 둔 기록이 지금 보이는 도서와 다르면(검토를 바꾼 직후의
 * 이전 값) 해당하지 않는다.
 */
export function findRelocation(
  decisions: readonly MisplacementDecision[],
  target: { observationId: number; bookId: number | undefined },
): MisplacementDecision | null {
  return (
    decisions.find(
      (d) => d.effective && d.observationId === target.observationId && d.bookId === target.bookId,
    ) ?? null
  )
}
