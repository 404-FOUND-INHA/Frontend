import { ApiError, ERROR_CODE } from '@/api/ApiError'
import type { CompositeCandidateStatus } from '@/types/scan/evaluation'
import type { EvaluationStage, EvaluationStatusResponse, EvaluationRunStatus } from '@/types/scan/evaluationRun'
import { seoulDateTimeWithMillis } from '@/utils/seoulTime'
import type { MockData, MockEvaluation, MockEvaluationRun } from './types'

// 회차 가치평가의 Mock (Backend EvaluationRunService). 시연과 검증을 위해 시간으로 상태가 바뀐다.
// 상태는 저장하지 않고 시작 시각과 지금 시각으로 계산한다. 평가 결과(MockEvaluation)는 종합 평가가 끝나는 때 만든다.
// 이 진행 상태는 Mock 모드에서만 쓴다. http 모드는 Backend의 응답만 쓴다.
//
// 시나리오: 처음 실행할 때(확정, 또는 실행 이력이 없는 회차의 첫 평가)마다 순서대로 완료 → 일부 실패 → 실패가 되고,
// 재시도는 항상 완료된다. 평가 대상이 없으면 바로 완료다.

export const MOCK_RUN_TIMING = {
  /** 확정 직후 PENDING으로 머무는 시간 */
  pendingMs: 1500,
  /** 도서 한 권을 처리하는 시간. 대상이 많으면 전체가 jevMaxMs를 넘지 않게 줄인다. */
  perBookMs: 500,
  jevMaxMs: 10_000,
  /** 종합 평가 단계 */
  compositeMs: 2000,
  /** 실패 상태로 바뀌기까지 걸리는 시간 */
  failAfterMs: 600,
} as const

const SCENARIOS = ['COMPLETED', 'PARTIALLY_FAILED', 'FAILED'] as const
const MAX_FAILED_BOOKS = 2

const FAILURE_REASON = '평가 서비스가 응답하지 않았습니다.'
const FAILED_MESSAGE = '평가 서비스에 연결하지 못해 가치평가를 마치지 못했습니다. 잠시 뒤 다시 시도해 주세요.'

/** 평가 대상과 시나리오로 실행을 만든다. previous가 있으면 그 실행에서 JEV 결과가 있는 도서는 다시 평가하지 않는다. */
export function createRun(
  data: MockData,
  sessionId: number,
  targets: readonly number[],
  nowMs: number,
  previous?: MockEvaluationRun,
): MockEvaluationRun {
  const runs = data.evaluationRuns ?? []
  // 재시도는 순번에 세지 않는다.
  const firstRuns = runs.filter((r) => !r.retry).length
  const outcome = previous || targets.length === 0 ? 'COMPLETED' : SCENARIOS[firstRuns % SCENARIOS.length]
  const reused = previous ? succeededBooks(previous, nowMs) : []
  const pending = targets.filter((id) => !reused.includes(id))
  return {
    id: runs.reduce((max, r) => Math.max(max, r.id), 0) + 1,
    sessionId,
    startedAtMs: nowMs,
    startedAt: seoulDateTimeWithMillis(nowMs),
    targets: [...targets],
    reused: targets.filter((id) => reused.includes(id)),
    retry: previous !== undefined,
    outcome,
    failedBookIds: outcome === 'PARTIALLY_FAILED' ? pending.slice(-MAX_FAILED_BOOKS) : [],
    materialized: false,
  }
}

function jevPlan(run: MockEvaluationRun) {
  const toProcess = run.targets.filter((id) => !run.reused.includes(id))
  const perBook = toProcess.length === 0 ? 0 : Math.min(MOCK_RUN_TIMING.perBookMs, MOCK_RUN_TIMING.jevMaxMs / toProcess.length)
  // 실패 시나리오는 대상의 절반을 처리한 뒤 멈춘다.
  const reachable = run.outcome === 'FAILED' ? Math.floor(toProcess.length / 2) : toProcess.length
  return { toProcess, perBook, reachable }
}

/** 이 실행에서 JEV 결과가 생긴 도서(재사용 포함). 지금 시각까지 처리한 만큼이다. */
function succeededBooks(run: MockEvaluationRun, nowMs: number): number[] {
  const view = viewOf(run, nowMs)
  const { toProcess } = jevPlan(run)
  const processed = toProcess.slice(0, view.processedNew)
  return [...run.reused, ...processed.filter((id) => !run.failedBookIds.includes(id))]
}

interface RunView {
  status: EvaluationRunStatus
  stage: EvaluationStage | null
  processedNew: number
  endedAtMs: number | null
}

/** 지금 시각의 진행 상태 */
function viewOf(run: MockEvaluationRun, nowMs: number): RunView {
  const { pendingMs, compositeMs, failAfterMs } = MOCK_RUN_TIMING
  const { perBook, reachable } = jevPlan(run)
  const t = nowMs - run.startedAtMs
  if (t < pendingMs) return { status: 'PENDING', stage: null, processedNew: 0, endedAtMs: null }
  const jevElapsed = t - pendingMs
  const processedNew = perBook === 0 ? reachable : Math.min(reachable, Math.floor(jevElapsed / perBook))
  const jevDoneAt = perBook * reachable
  if (run.outcome === 'FAILED') {
    const failedAt = pendingMs + jevDoneAt + failAfterMs
    if (t >= failedAt) return { status: 'FAILED', stage: 'JEV', processedNew, endedAtMs: run.startedAtMs + failedAt }
    return { status: 'RUNNING', stage: 'JEV', processedNew, endedAtMs: null }
  }
  if (jevElapsed < jevDoneAt) return { status: 'RUNNING', stage: 'JEV', processedNew, endedAtMs: null }
  const endedAt = pendingMs + jevDoneAt + compositeMs
  if (t < endedAt) return { status: 'RUNNING', stage: 'COMPOSITE', processedNew, endedAtMs: null }
  return { status: run.outcome, stage: null, processedNew, endedAtMs: run.startedAtMs + endedAt }
}

/** 시연용 점수. 도서마다 같은 값이고, 절반쯤이 기준(50점) 이상이라 폐기 검토 후보가 된다. */
function scoreOf(bookId: number): number {
  return 38 + ((bookId * 7) % 30)
}

/** 종합 평가가 끝난 실행의 평가 결과를 만든다. 이미 있는 평가는 같은 ID로 바꿔, 붙어 있는 조치가 끊기지 않게 한다. */
function materialize(data: MockData, run: MockEvaluationRun, endedAtMs: number): void {
  const evaluatedAt = seoulDateTimeWithMillis(endedAtMs)
  let nextId = data.evaluations.reduce((max, e) => Math.max(max, e.id), 0) + 1
  for (const bookId of run.targets) {
    const failed = run.failedBookIds.includes(bookId)
    const score = failed ? null : scoreOf(bookId)
    const candidateStatus: CompositeCandidateStatus =
      score === null ? 'NOT_EVALUABLE' : score >= 50 ? 'DISPOSAL_REVIEW' : 'KEEP'
    const existing = data.evaluations.find((e) => e.sessionId === run.sessionId && e.bookId === bookId)
    if (existing) Object.assign(existing, { finalScore: score, candidateStatus, evaluatedAt })
    else {
      const created: MockEvaluation = {
        id: nextId,
        sessionId: run.sessionId,
        bookId,
        finalScore: score,
        candidateStatus,
        profileVersion: 'v2',
        evaluatedAt,
      }
      nextId += 1
      data.evaluations.push(created)
    }
  }
}

/** 시간이 지나 끝난 실행의 평가 결과를 한 번만 만든다. 평가 결과를 읽기 전에 부른다. */
export function settleRuns(data: MockData, nowMs: number): void {
  for (const run of data.evaluationRuns ?? []) {
    if (run.materialized) continue
    const { status, endedAtMs } = viewOf(run, nowMs)
    if (endedAtMs === null) continue
    if (status !== 'FAILED') materialize(data, run, endedAtMs)
    run.materialized = true
  }
}

export function latestRun(data: MockData, sessionId: number): MockEvaluationRun | undefined {
  return (data.evaluationRuns ?? []).filter((r) => r.sessionId === sessionId).at(-1)
}

/** 회차의 가장 최근 실행 상태. 실행 이력이 없으면 NOT_STARTED다. */
export function runStatusOf(data: MockData, sessionId: number, nowMs: number): EvaluationRunStatus {
  const run = latestRun(data, sessionId)
  return run ? viewOf(run, nowMs).status : 'NOT_STARTED'
}

/** 상태 조회 응답. 진행 중에는 종합 평가 값을 0으로 둔다. */
export function statusResponse(data: MockData, sessionId: number, sessionStatus: EvaluationStatusResponse['sessionStatus'], nowMs: number): EvaluationStatusResponse {
  const run = latestRun(data, sessionId)
  if (!run) {
    return {
      sessionId, sessionStatus, status: 'NOT_STARTED', stage: null, totalBooks: 0, processedBooks: 0, jevSucceeded: 0,
      jevFailed: 0, evaluatedBooks: 0, notEvaluable: 0, disposalCandidates: 0, startedAt: null, completedAt: null,
      retryable: sessionStatus === 'COMPLETED', errorMessage: null, failures: [],
    }
  }
  const view = viewOf(run, nowMs)
  const { toProcess } = jevPlan(run)
  const handled = toProcess.slice(0, view.processedNew)
  const failedHandled = handled.filter((id) => run.failedBookIds.includes(id))
  const processed = run.reused.length + handled.length
  const finished = view.status === 'COMPLETED' || view.status === 'PARTIALLY_FAILED'
  const evaluations = data.evaluations.filter((e) => e.sessionId === sessionId && run.targets.includes(e.bookId))
  return {
    sessionId,
    sessionStatus,
    status: view.status,
    stage: view.stage,
    // 처음에는 평가 대상 수를 아직 모른다.
    totalBooks: view.status === 'PENDING' ? 0 : run.targets.length,
    processedBooks: view.status === 'PENDING' ? 0 : processed,
    jevSucceeded: view.status === 'PENDING' ? 0 : processed - failedHandled.length,
    jevFailed: failedHandled.length,
    evaluatedBooks: finished ? run.targets.length : 0,
    notEvaluable: finished ? run.failedBookIds.length : 0,
    disposalCandidates: finished ? evaluations.filter((e) => e.candidateStatus === 'DISPOSAL_REVIEW').length : 0,
    startedAt: run.startedAt,
    completedAt: view.endedAtMs === null ? null : seoulDateTimeWithMillis(view.endedAtMs),
    retryable: sessionStatus === 'COMPLETED' && (view.status === 'FAILED' || view.status === 'PARTIALLY_FAILED'),
    errorMessage: view.status === 'FAILED' ? FAILED_MESSAGE : null,
    failures: view.status === 'PARTIALLY_FAILED' ? run.failedBookIds.map((bookId) => ({ bookId, reason: FAILURE_REASON })) : [],
  }
}

function conflict(code: string, message: string): ApiError {
  return new ApiError(409, { code, message, errors: [] })
}

/**
 * 재시도 전의 검사(Backend EvaluationRunService.retry): 확정된 회차(EVAL_005) → 진행 중(EVAL_007) → 완료(EVAL_008) →
 * 폐기 조치 저장(EVAL_009). 실행 이력이 없는 확정 회차는 처음 평가한다.
 */
export function assertRetryable(
  data: MockData,
  session: { id: number; status: string },
  nowMs: number,
  hasDisposalDecision: boolean,
): void {
  if (session.status !== 'COMPLETED') {
    throw conflict(ERROR_CODE.EVALUATION_SESSION_NOT_COMPLETED, '확정된 회차만 가치평가를 실행할 수 있습니다.')
  }
  const status = runStatusOf(data, session.id, nowMs)
  if (status === 'PENDING' || status === 'RUNNING') {
    throw conflict(ERROR_CODE.EVALUATION_RUN_IN_PROGRESS, '이 회차의 가치평가가 이미 진행 중입니다. 끝난 뒤 다시 요청해 주세요.')
  }
  if (status === 'COMPLETED') {
    throw conflict(ERROR_CODE.EVALUATION_ALREADY_COMPLETED, '이 회차의 가치평가는 이미 완료되었습니다.')
  }
  if (hasDisposalDecision) {
    throw conflict(ERROR_CODE.EVALUATION_LOCKED_BY_DISPOSAL, '폐기 조치가 저장된 회차는 평가를 다시 실행할 수 없습니다.')
  }
}
