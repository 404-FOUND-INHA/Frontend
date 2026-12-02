import { describe, expect, it } from 'vitest'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import { createDisposalDecisionStore } from '@/mocks/disposal/decisionStore'
import { assertRetryable, createRun, MOCK_RUN_TIMING, runStatusOf, settleRuns, statusResponse } from './evaluationRun'
import { createSeedData } from './seed'
import { createScanStore } from './store'
import { finalizableSeed, relocateAll } from '@/test/relocate'
import type { MockData } from './types'

// 가치평가 Mock의 상태 전환. 시간은 직접 정하고, 진행 값은 시작 시각과 지금 시각으로만 계산한다.

const { pendingMs, perBookMs, compositeMs, failAfterMs } = MOCK_RUN_TIMING
const T0 = Date.parse('2026-12-02T03:00:00Z')
const SESSION = 5
const BOOKS = [1, 2, 3, 4, 5, 6]

/** 시드에서 이 회차의 평가 결과를 지운 깨끗한 데이터. 실행 n개를 이미 마쳤다고 둘 수 있다. */
function freshData(previousRuns = 0): MockData {
  const data = createSeedData()
  data.evaluations = data.evaluations.filter((e) => e.sessionId !== SESSION)
  data.evaluationRuns = Array.from({ length: previousRuns }, (_, i) => ({
    id: i + 1, sessionId: 100 + i, startedAtMs: 0, startedAt: '', targets: [], reused: [], retry: false, outcome: 'COMPLETED' as const,
    failedBookIds: [], materialized: true,
  }))
  return data
}

const start = (data: MockData, targets = BOOKS) => {
  const run = createRun(data, SESSION, targets, T0)
  data.evaluationRuns = [...(data.evaluationRuns ?? []), run]
  return run
}
const at = (data: MockData, ms: number) => {
  settleRuns(data, T0 + ms)
  return statusResponse(data, SESSION, 'COMPLETED', T0 + ms)
}

describe('완료 시나리오', () => {
  it('PENDING → RUNNING(JEV) → RUNNING(COMPOSITE) → COMPLETED로 바뀐다', () => {
    const data = freshData()
    start(data)
    const pending = at(data, 100)
    expect([pending.status, pending.stage, pending.totalBooks, pending.processedBooks]).toEqual(['PENDING', null, 0, 0])

    const jev = at(data, pendingMs + perBookMs * 2 + 10)
    expect([jev.status, jev.stage, jev.totalBooks, jev.processedBooks, jev.jevSucceeded, jev.jevFailed]).toEqual(['RUNNING', 'JEV', 6, 2, 2, 0])

    const composite = at(data, pendingMs + perBookMs * 6 + 10)
    expect([composite.status, composite.stage, composite.processedBooks, composite.totalBooks]).toEqual(['RUNNING', 'COMPOSITE', 6, 6])
    // 종합 평가 단계에는 결과가 아직 없다.
    expect([composite.evaluatedBooks, composite.disposalCandidates]).toEqual([0, 0])
    expect(data.evaluations.filter((e) => e.sessionId === SESSION)).toEqual([])

    const done = at(data, pendingMs + perBookMs * 6 + compositeMs + 10)
    expect([done.status, done.evaluatedBooks, done.notEvaluable, done.retryable]).toEqual(['COMPLETED', 6, 0, false])
    expect(done.completedAt).not.toBeNull()
    const saved = data.evaluations.filter((e) => e.sessionId === SESSION)
    expect(saved).toHaveLength(6)
    expect(done.disposalCandidates).toBe(saved.filter((e) => e.candidateStatus === 'DISPOSAL_REVIEW').length)
  })

  it('처리 권수는 줄지 않고 전체를 넘지 않는다', () => {
    const data = freshData()
    start(data)
    let last = 0
    for (let ms = 0; ms < pendingMs + perBookMs * 6 + compositeMs + 500; ms += 137) {
      const { processedBooks, totalBooks } = at(data, ms)
      expect(processedBooks).toBeGreaterThanOrEqual(last)
      expect(processedBooks).toBeLessThanOrEqual(totalBooks)
      last = processedBooks
    }
  })

  it('평가 대상이 0권이어도 정상 완료다', () => {
    const data = freshData()
    start(data, [])
    const done = at(data, pendingMs + compositeMs + 10)
    expect([done.status, done.totalBooks, done.evaluatedBooks, done.disposalCandidates]).toEqual(['COMPLETED', 0, 0, 0])
  })
})

describe('일부 실패와 실패 시나리오', () => {
  it('두 번째 확정은 일부 실패로 끝나고 실패 도서가 판정 불가가 된다', () => {
    const data = freshData(1)
    start(data)
    const mid = at(data, pendingMs + perBookMs * 5 + 10)
    expect([mid.status, mid.jevFailed, mid.failures]).toEqual(['RUNNING', 1, []])

    const done = at(data, pendingMs + perBookMs * 6 + compositeMs + 10)
    expect([done.status, done.jevSucceeded, done.jevFailed, done.notEvaluable, done.retryable]).toEqual(['PARTIALLY_FAILED', 4, 2, 2, true])
    expect(done.failures.map((f) => f.bookId)).toEqual([5, 6])
    const failed = data.evaluations.filter((e) => e.sessionId === SESSION && e.candidateStatus === 'NOT_EVALUABLE')
    expect(failed.map((e) => e.bookId).sort()).toEqual([5, 6])
  })

  it('세 번째 확정은 JEV 단계에서 실패하고 평가 결과를 만들지 않는다', () => {
    const data = freshData(2)
    start(data)
    const done = at(data, pendingMs + perBookMs * 3 + failAfterMs + 10)
    expect([done.status, done.stage, done.processedBooks, done.retryable]).toEqual(['FAILED', 'JEV', 3, true])
    expect(done.errorMessage).toBeTruthy()
    expect(data.evaluations.filter((e) => e.sessionId === SESSION)).toEqual([])
  })
})

describe('시나리오 순번', () => {
  it('재시도 실행은 순번에 세지 않는다', () => {
    const data = freshData(1)
    data.evaluationRuns!.push({ ...data.evaluationRuns![0], id: 9, retry: true })
    // 처음 실행은 1개뿐이므로 다음 처음 실행은 두 번째 시나리오(일부 실패)다.
    expect(createRun(data, SESSION, BOOKS, T0).outcome).toBe('PARTIALLY_FAILED')
  })
})

describe('재시도', () => {
  const retry = (data: MockData, at0: number) => {
    const previous = data.evaluationRuns!.at(-1)
    const run = createRun(data, SESSION, previous!.targets, T0 + at0, previous)
    data.evaluationRuns = [...data.evaluationRuns!, run]
    return run
  }

  it('일부 실패 뒤 재시도는 성공한 도서를 다시 평가하지 않고 완료된다', () => {
    const data = freshData(1)
    start(data)
    const failedAt = pendingMs + perBookMs * 6 + compositeMs + 100
    expect(at(data, failedAt).status).toBe('PARTIALLY_FAILED')

    retry(data, failedAt)
    const first = at(data, failedAt + pendingMs + 10)
    // 재시도를 시작해도 이전 실패가 이어져 보이지 않고, 이미 평가한 도서는 처리한 것으로 센다.
    expect(first.status).toBe('RUNNING')
    expect([first.totalBooks, first.processedBooks, first.jevFailed]).toEqual([6, 4, 0])

    const done = at(data, failedAt + pendingMs + perBookMs * 2 + compositeMs + 100)
    expect([done.status, done.notEvaluable, done.failures]).toEqual(['COMPLETED', 0, []])
    expect(data.evaluations.filter((e) => e.sessionId === SESSION && e.candidateStatus === 'NOT_EVALUABLE')).toEqual([])
  })

  it('진행 중·완료·폐기 조치 저장·미확정은 다시 실행할 수 없다', () => {
    const data = freshData()
    start(data)
    const code = (fn: () => void) => {
      try {
        fn()
      } catch (e) {
        return (e as ApiError).code
      }
      return null
    }
    const session = { id: SESSION, status: 'COMPLETED' }
    expect(code(() => assertRetryable(data, session, T0 + 100, false))).toBe(ERROR_CODE.EVALUATION_RUN_IN_PROGRESS)
    settleRuns(data, T0 + 60_000)
    expect(code(() => assertRetryable(data, session, T0 + 60_000, false))).toBe(ERROR_CODE.EVALUATION_ALREADY_COMPLETED)
    expect(code(() => assertRetryable(freshData(), { id: SESSION, status: 'REVIEW' }, T0, false))).toBe(
      ERROR_CODE.EVALUATION_SESSION_NOT_COMPLETED,
    )
    const failed = freshData(2)
    start(failed)
    expect(code(() => assertRetryable(failed, session, T0 + 60_000, true))).toBe(ERROR_CODE.EVALUATION_LOCKED_BY_DISPOSAL)
    expect(code(() => assertRetryable(failed, session, T0 + 60_000, false))).toBeNull()
  })

  it('실행 이력이 없는 확정 회차는 기존 결과가 있어도 NOT_STARTED이고 처음 평가할 수 있다', () => {
    const data = createSeedData()
    const status = statusResponse(data, SESSION, 'COMPLETED', T0)
    expect([status.status, status.retryable, status.totalBooks]).toEqual(['NOT_STARTED', true, 0])
    expect(() => assertRetryable(data, { id: SESSION, status: 'COMPLETED' }, T0, false)).not.toThrow()
    expect(statusResponse(data, 1, 'REVIEW', T0).retryable).toBe(false)
  })
})

describe('폐기 조치 제한', () => {
  const candidateOf = (data: MockData) => data.evaluations.find((e) => e.sessionId === SESSION && e.candidateStatus === 'DISPOSAL_REVIEW')!
  const decide = (data: MockData, evaluationId: number) =>
    createDisposalDecisionStore([]).decide(data, evaluationId, { decision: 'KEEP', memo: null }, 1, '2026-12-02T12:00:00')
  const withStates = (data: MockData, ms: number) => {
    settleRuns(data, T0 + ms)
    return { ...data, evaluationRunStates: { [SESSION]: runStatusOf(data, SESSION, T0 + ms) } }
  }

  it('가치평가가 진행 중이거나 일부 실패한 회차에는 저장하지 않는다', () => {
    const data = freshData(1)
    start(data)
    // 일부 실패로 끝난 뒤에도 후보에는 조치할 수 없다.
    const finished = withStates(data, pendingMs + perBookMs * 6 + compositeMs + 100)
    const candidate = candidateOf(finished)
    expect(finished.evaluationRunStates[SESSION]).toBe('PARTIALLY_FAILED')
    try {
      decide(finished, candidate.id)
      expect.unreachable()
    } catch (e) {
      expect((e as ApiError).code).toBe(ERROR_CODE.DISPOSAL_EVALUATION_NOT_COMPLETED)
    }
  })

  it('완료한 회차와 실행 이력이 없는 과거 회차에는 저장한다', () => {
    const data = freshData()
    start(data)
    const done = withStates(data, pendingMs + perBookMs * 6 + compositeMs + 100)
    expect(decide(done, candidateOf(done).id).decision).toBe('KEEP')

    const legacy = createSeedData()
    const target = legacy.evaluations.find((e) => e.candidateStatus === 'DISPOSAL_REVIEW')!
    expect(legacy.evaluationRunStates).toBeUndefined()
    expect(decide(legacy, target.id).decision).toBe('KEEP')
  })
})

describe('저장소의 확정 연동', () => {
  it('확정하면 평가가 자동으로 시작하고 시간이 지나면 완료된다', () => {
    let now = T0
    const store = createScanStore(finalizableSeed(createSeedData()), { now: () => now })
    relocateAll(store, 3)
    expect(store.getEvaluationStatus(3).status).toBe('NOT_STARTED')
    const { confirmedBooks } = store.finalizeSession(3).summary
    expect(store.getEvaluationStatus(3)).toMatchObject({ status: 'PENDING', sessionStatus: 'COMPLETED' })
    now += pendingMs + 1
    expect(store.getEvaluationStatus(3)).toMatchObject({ status: 'RUNNING', stage: 'JEV', totalBooks: confirmedBooks })
    now += 60_000
    const done = store.getEvaluationStatus(3)
    expect([done.status, done.evaluatedBooks]).toEqual(['COMPLETED', confirmedBooks])
    expect(store.getDisposalCandidates(3).summary.total).toBe(confirmedBooks)
  })

  it('끝나기 전의 폐기 검토 후보는 비어 있고, 다른 회차의 상태와 섞이지 않는다', () => {
    const store = createScanStore(finalizableSeed(createSeedData()), { now: () => T0 })
    relocateAll(store, 3)
    store.finalizeSession(3)
    expect(store.getDisposalCandidates(3).summary.total).toBe(0)
    expect(store.getEvaluationStatus(5).status).toBe('NOT_STARTED')
  })
})
