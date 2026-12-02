import { ApiError } from '@/api/ApiError'
import { getMissingCandidates } from '@/api/scanResults'
import { isSessionNotFound } from '@/api/outcome'
import type { MissingCandidateResponse } from '@/types/scan/missingCandidate'
import { fetchAllPages, MAX_PAGE_SIZE } from './fetchAllPages'

// 소재불명 조치를 저장하기 직전의 확인. 저장은 덮어쓰기라, 화면을 연 뒤 다른 사용자가 확인 결과를 기록했으면 보내지
// 않는다. 조회와 저장 사이에 바뀌는 경우까지 막지는 못한다.

export const MISSING_STALE_CODE = 'CLIENT_MISSING_CHANGED'
export const MISSING_UNVERIFIED_CODE = 'CLIENT_MISSING_UNVERIFIED'

const blocked = (code: string) =>
  new ApiError(0, { code, message: '소재불명 조치 요청을 보내지 않았습니다.', errors: [] })

const recordKeyOf = ({ status, note, reviewedAt }: MissingCandidateResponse) =>
  JSON.stringify([status, note, reviewedAt?.slice(0, 23) ?? null])

export async function assertMissingUnchanged(sessionId: number, base: MissingCandidateResponse): Promise<void> {
  let latest: MissingCandidateResponse | undefined
  try {
    const { content } = await fetchAllPages((page) => getMissingCandidates(sessionId, { page, size: MAX_PAGE_SIZE }))
    latest = content.find((candidate) => candidate.candidateId === base.candidateId)
  } catch (error) {
    throw isSessionNotFound(error) ? error : blocked(MISSING_UNVERIFIED_CODE)
  }
  if (!latest || recordKeyOf(latest) !== recordKeyOf(base)) throw blocked(MISSING_STALE_CODE)
}
