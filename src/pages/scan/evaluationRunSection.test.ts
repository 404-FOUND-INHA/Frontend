import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { disposalCandidatesInfiniteQueryOptions } from '@/hooks/scan/useDisposalCandidates'
import { evaluationStatusQueryOptions } from '@/hooks/scan/useEvaluationStatus'
import { createSeedData } from '@/mocks/scan/seed'
import { resetScanStore } from '@/mocks/scan/store'
import type { EvaluationStatusResponse } from '@/types/scan/evaluationRun'
import EvaluationRunSection from './EvaluationRunSection'

// 가치평가 카드를 정적 마크업으로 렌더링해 상태별 화면을 확인한다. 1초 조회와 진행바 전환은 브라우저에서 확인한다.

const SESSION = 5
let client: QueryClient

beforeEach(() => {
  resetScanStore({ data: createSeedData() })
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, refetchOnMount: false, staleTime: 60_000 } } })
})
afterEach(() => client.clear())

const base: EvaluationStatusResponse = {
  sessionId: SESSION, sessionStatus: 'COMPLETED', status: 'NOT_STARTED', stage: null, totalBooks: 0, processedBooks: 0,
  jevSucceeded: 0, jevFailed: 0, evaluatedBooks: 0, notEvaluable: 0, disposalCandidates: 0, startedAt: null,
  completedAt: null, retryable: false, errorMessage: null, failures: [],
}
const render = (status?: Partial<EvaluationStatusResponse>) => {
  if (status) client.setQueryData(evaluationStatusQueryOptions(SESSION).queryKey, { ...base, ...status })
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(EvaluationRunSection, { sessionId: SESSION })))
}
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

describe('상태별 화면', () => {
  it('상태를 받기 전에는 확인 중이고, 평가 실패처럼 보이지 않는다', () => {
    const html = render()
    expect(text(html)).toContain('가치평가 상태를 확인하는 중')
    expect(html).not.toContain('실패')
  })

  it('PENDING: 준비 중, 화면을 나가도 계속된다는 안내, 진행률은 없다', () => {
    const html = render({ status: 'PENDING', startedAt: '2026-12-02T10:00:00' })
    expect(text(html)).toContain('가치평가를 준비하고 있습니다')
    expect(text(html)).toContain('이 화면을 나가도 가치평가는 계속 진행됩니다')
    expect(html).toContain('eval-spinner')
    expect(html).not.toContain('role="progressbar"')
  })

  it('RUNNING(JEV): 처리 권수, 실제 진행률, 성공·실패 권수와 진행바', () => {
    const html = render({ status: 'RUNNING', stage: 'JEV', totalBooks: 8, processedBooks: 3, jevSucceeded: 2, jevFailed: 1 })
    const t = text(html)
    expect(t).toContain('JEV 평가 진행 중')
    expect(t).toContain('처리 3 / 8권')
    expect(t).toContain('37%')
    expect(t).toContain('평가 성공 2권')
    expect(t).toContain('평가 실패 1권')
    const bar = /<div class="eval-bar"[^>]*>/.exec(html)![0]
    expect(bar).toContain('role="progressbar"')
    expect(bar).toContain('aria-valuenow="3"')
    expect(bar).toContain('aria-valuemax="8"')
    expect(html).toContain('style="width:37.50%"')
  })

  it('RUNNING(JEV)에서 대상 수를 모르면 퍼센트를 만들지 않는다', () => {
    const html = render({ status: 'RUNNING', stage: 'JEV', totalBooks: 0 })
    expect(text(html)).toContain('평가 대상 도서를 확인하는 중')
    expect(html).not.toContain('role="progressbar"')
    expect(html).not.toContain('%')
  })

  it('RUNNING(COMPOSITE): JEV는 끝났고 종합 평가 중이며 퍼센트를 만들지 않는다. 완료로 보이지 않는다', () => {
    const html = render({ status: 'RUNNING', stage: 'COMPOSITE', totalBooks: 8, processedBooks: 8 })
    const t = text(html)
    expect(t).toContain('JEV 평가 완료 · 8 / 8권 처리')
    expect(t).toContain('종합 가치평가 진행 중')
    expect(t).not.toContain('가치평가가 완료되었습니다')
    expect(html).not.toContain('role="progressbar"')
    expect(html).not.toContain('%')
  })

  it('COMPLETED: 처리·폐기 검토 후보·판정 불가 권수와 완료 일시', () => {
    const t = text(render({ status: 'COMPLETED', totalBooks: 8, processedBooks: 8, evaluatedBooks: 8, disposalCandidates: 3, notEvaluable: 1, completedAt: '2026-12-02T10:30:00' }))
    expect(t).toContain('가치평가가 완료되었습니다')
    expect(t).toContain('평가 처리 8권')
    expect(t).toContain('폐기 검토 후보 3권')
    expect(t).toContain('판정 불가 1권')
    expect(t).toContain('완료 2026.12.02 10:30')
  })

  it('COMPLETED: 평가 대상이 0권이어도 정상 완료다', () => {
    const t = text(render({ status: 'COMPLETED', completedAt: '2026-12-02T10:30:00' }))
    expect(t).toContain('가치평가가 완료되었습니다')
    expect(t).toContain('평가할 도서가 없어 바로 완료')
    expect(t).not.toContain('실패')
  })

  it('PARTIALLY_FAILED: 성공·실패 권수, 판정 불가, 실패 도서 보기와 재시도(사서)', () => {
    const html = render({
      status: 'PARTIALLY_FAILED', totalBooks: 8, processedBooks: 8, jevSucceeded: 6, jevFailed: 2, evaluatedBooks: 8,
      notEvaluable: 2, disposalCandidates: 3, retryable: true, failures: [{ bookId: 5, reason: '응답 없음' }, { bookId: 6, reason: 'java.lang.Exception' }],
    })
    const t = text(html)
    expect(t).toContain('일부 도서의 평가에 실패했습니다')
    expect(t).toContain('평가 성공 6권')
    expect(t).toContain('평가 실패 2권')
    expect(t).toContain('판정 불가 2권')
    expect(t).toContain('실패 도서 2권 보기')
    expect(t).toContain('가치평가 다시 시도')
    // 회차가 실패한 것처럼 쓰지 않는다.
    expect(t).not.toContain('회차를 확정하지 못')
  })

  it('FAILED: 오류 메시지를 정리해 보이고, 회차 확정은 정상이라고 알리며, 재시도를 준다', () => {
    const t = text(render({ status: 'FAILED', totalBooks: 8, processedBooks: 4, jevSucceeded: 4, retryable: true, errorMessage: 'java.lang.IllegalStateException: boom' }))
    expect(t).toContain('가치평가에 실패했습니다')
    expect(t).toContain('가치평가 중 문제가 생겼습니다. 다시 시도해 주세요.')
    expect(t).not.toContain('IllegalStateException')
    expect(t).toContain('장서점검 회차는 정상적으로 확정되었고')
    expect(t).toContain('가치평가 다시 시도')
  })

  it('재시도할 수 없는 상태(retryable=false)에는 버튼을 두지 않는다', () => {
    expect(text(render({ status: 'FAILED', retryable: false, errorMessage: '실패' }))).not.toContain('가치평가 다시 시도')
  })
})

describe('실행 이력이 없는 회차', () => {
  it('기존 평가 결과가 있으면 미평가로 보지 않고 실행 버튼을 두지 않는다', async () => {
    await client.fetchInfiniteQuery(disposalCandidatesInfiniteQueryOptions(SESSION))
    const t = text(render({ status: 'NOT_STARTED', retryable: true }))
    expect(t).toContain('자동 가치평가를 도입하기 전에 평가를 마친 회차')
    expect(t).not.toContain('가치평가 실행')
    expect(t).not.toContain('아직 가치평가를 하지 않았습니다')
  })

  it('평가 결과가 없으면 처음 평가를 실행할 수 있다', async () => {
    // 평가 결과가 없는 확정 회차
    const data = createSeedData()
    data.evaluations = data.evaluations.filter((e) => e.sessionId !== SESSION)
    resetScanStore({ data })
    await client.fetchInfiniteQuery(disposalCandidatesInfiniteQueryOptions(SESSION))
    const t = text(render({ status: 'NOT_STARTED', retryable: true }))
    expect(t).toContain('아직 가치평가를 하지 않았습니다')
    expect(t).toContain('가치평가 실행')
  })

  it('평가 결과를 아직 확인하지 못했으면 아무것도 보이지 않는다', () => {
    expect(render({ status: 'NOT_STARTED', retryable: true })).toBe('')
  })
})
