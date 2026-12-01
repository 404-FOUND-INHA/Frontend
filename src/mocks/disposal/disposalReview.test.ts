import { beforeEach, describe, expect, it } from 'vitest'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import { findDisposalDecision, getBookEvaluation, saveDisposalDecision } from '@/api/disposalDecisions'
import { SEED_SESSION_IDS, SEED_ZONES, createSeedData } from '@/mocks/scan/seed'
import { resetScanStore } from '@/mocks/scan/store'
import { SEED_DECISIONS, createDisposalDecisionStore, resetDisposalDecisionStore } from './decisionStore'
import { getMockEvaluationDetail } from './evaluationDetail'

const data = createSeedData()
const SESSION = SEED_SESSION_IDS.COMPLETED_LATEST
const candidates = data.evaluations.filter((e) => e.sessionId === SESSION && e.candidateStatus === 'DISPOSAL_REVIEW')
const decided = new Set(SEED_DECISIONS.map((d) => d.bookId))
const undecided = candidates.find((e) => !decided.has(e.bookId))!
const kept = data.evaluations.find((e) => e.candidateStatus === 'KEEP')!
const NOW = '2026-12-01T10:00:00'

const expectApiError = (fn: () => unknown, status: number, code: string) => {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status, code })
    return
  }
  throw new Error('오류가 나지 않았습니다')
}

describe('Mock 조치 저장', () => {
  it('처음 저장하면 조치를 만들고 메모 앞뒤 공백을 지운다', () => {
    const store = createDisposalDecisionStore(SEED_DECISIONS)
    const saved = store.decide(data, undecided.id, { decision: 'DISPOSE', memo: '  내용 갱신본 있음 ' }, 1, NOW)
    expect(saved).toMatchObject({ evaluationId: undecided.id, bookId: undecided.bookId, decision: 'DISPOSE', memo: '내용 갱신본 있음', decidedAt: NOW })
    expect(store.list(data, { size: 100 }).totalElements).toBe(SEED_DECISIONS.length + 1)
  })

  it('다시 저장하면 같은 조치를 바꾸고, 공백 메모는 비운다', () => {
    const store = createDisposalDecisionStore(SEED_DECISIONS)
    const first = store.decide(data, undecided.id, { decision: 'DISPOSE', memo: 'a' }, 1, NOW)
    const second = store.decide(data, undecided.id, { decision: 'HOLD', memo: '   ' }, 1, '2026-12-01T11:00:00')
    expect(second).toMatchObject({ decisionId: first.decisionId, decision: 'HOLD', memo: null })
    expect(store.list(data, { size: 100 }).totalElements).toBe(SEED_DECISIONS.length + 1)
  })

  it('같은 조치·메모면 저장 시각을 바꾸지 않는다', () => {
    const store = createDisposalDecisionStore(SEED_DECISIONS)
    store.decide(data, undecided.id, { decision: 'KEEP' }, 1, NOW)
    expect(store.decide(data, undecided.id, { decision: 'KEEP', memo: '' }, 1, '2026-12-02T00:00:00').decidedAt).toBe(NOW)
  })

  it('후보가 아니면 409, 평가가 없으면 404이고 아무것도 바뀌지 않는다', () => {
    const store = createDisposalDecisionStore(SEED_DECISIONS)
    expectApiError(() => store.decide(data, kept.id, { decision: 'DISPOSE' }, 1, NOW), 409, ERROR_CODE.DISPOSAL_NOT_CANDIDATE)
    expectApiError(() => store.decide(data, 999_999, { decision: 'DISPOSE' }, 1, NOW), 404, ERROR_CODE.EVALUATION_NOT_FOUND)
    expectApiError(
      () => store.decide(data, undecided.id, { decision: 'DISPOSE', memo: 'x'.repeat(501) }, 1, NOW),
      400,
      ERROR_CODE.INVALID_INPUT,
    )
    expect(store.list(data, { size: 100 }).totalElements).toBe(SEED_DECISIONS.length)
  })
})

describe('Mock 평가 상세', () => {
  it('종합 평가 ID와 점수, 선정 근거를 돌려준다', () => {
    const detail = getMockEvaluationDetail(data, SESSION, undecided.bookId)
    expect(detail.composite).toMatchObject({
      evaluationId: undecided.id,
      finalScore: undecided.finalScore,
      candidateStatus: 'DISPOSAL_REVIEW',
    })
    expect(detail.composite.reason).toContain('폐기 검토 후보')
    expect(detail.book.bookId).toBe(undecided.bookId)
  })

  it('회차가 없으면 SCAN_001, 평가가 없으면 EVAL_006', () => {
    expectApiError(() => getMockEvaluationDetail(data, 999_999, undecided.bookId), 404, ERROR_CODE.SCAN_SESSION_NOT_FOUND)
    expectApiError(() => getMockEvaluationDetail(data, SESSION, 999_999), 404, ERROR_CODE.EVALUATION_NOT_FOUND)
  })
})

describe('조치 API (mock 모드)', () => {
  // 테스트 모드에서는 Mock 지연이 없다.
  beforeEach(() => {
    resetScanStore()
    resetDisposalDecisionStore()
  })
  const run = <T,>(promise: Promise<T>) => promise

  it('평가 상세로 얻은 평가 ID에 저장하면 그 평가의 현재 조치로 찾을 수 있다', async () => {
    const detail = await run(getBookEvaluation(SESSION, undecided.bookId))
    expect(await run(findDisposalDecision(detail.composite.evaluationId, SEED_ZONES.HUMANITIES))).toBeNull()
    await run(saveDisposalDecision(detail.composite.evaluationId, { decision: 'KEEP', memo: '지역 자료' }))
    expect(await run(findDisposalDecision(detail.composite.evaluationId, SEED_ZONES.HUMANITIES))).toMatchObject({
      decision: 'KEEP',
      memo: '지역 자료',
    })
  })

  it('시드 조치도 평가 ID로 찾는다', async () => {
    const seed = SEED_DECISIONS[0]
    const evaluation = data.evaluations.find((e) => e.sessionId === seed.sessionId && e.bookId === seed.bookId)!
    expect(await run(findDisposalDecision(evaluation.id))).toMatchObject({ decision: seed.decision })
  })
})
