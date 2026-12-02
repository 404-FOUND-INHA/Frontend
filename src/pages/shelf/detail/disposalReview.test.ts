import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bookEvaluationQueryOptions, disposalDecisionOfQueryOptions } from '@/hooks/disposal/useDisposalReview'
import { evaluationSettingsQueryOptions } from '@/hooks/evaluation/useEvaluationSettings'
import { resetDisposalDecisionStore } from '@/mocks/disposal/decisionStore'
import { resetEvaluationSettingsStore } from '@/mocks/evaluation/settingsStore'
import { SEED_SESSION_IDS, SEED_ZONES, createSeedData } from '@/mocks/scan/seed'
import { resetScanStore } from '@/mocks/scan/store'
import DisposalReview from './DisposalReview'

// 하단 카드의 폐기 검토 후보 조치를 정적 마크업으로 확인한다. 선택·저장 조작은 브라우저에서 확인한다.

const SESSION = SEED_SESSION_IDS.COMPLETED_LATEST
const data = createSeedData()
const candidate = data.evaluations.find((e) => e.sessionId === SESSION && e.candidateStatus === 'DISPOSAL_REVIEW')!
let client: QueryClient

beforeEach(() => {
  resetScanStore()
  resetDisposalDecisionStore([])
  resetEvaluationSettingsStore()
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })
})
afterEach(() => {
  client.clear()
  vi.unstubAllEnvs()
})

const render = () =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        MemoryRouter,
        null,
        createElement(DisposalReview, {
          sessionId: SESSION,
          zone: SEED_ZONES.HUMANITIES,
          bookId: candidate.bookId,
          shelfCode: 'N3-04',
          detectedOrder: 3,
          copyNumber: 'C.2',
        }),
      ),
    ),
  )

describe('폐기 검토 후보 조치 카드', () => {
  it('평가를 불러오기 전에는 위치와 불러오는 중을 보여 준다', () => {
    const html = render()
    expect(html).toContain('N3-04 · 왼쪽에서 3번째')
    expect(html).toContain('C.2')
    expect(html).toContain('평가 정보를 불러오는 중')
  })

  it('점수와 조치 선택지, 검토 전 배지를 보여 주고 고르기 전에는 저장할 수 없다 (mock은 사서)', async () => {
    const detail = await client.fetchQuery(bookEvaluationQueryOptions(SESSION, candidate.bookId))
    await client.fetchQuery(disposalDecisionOfQueryOptions(detail.composite.evaluationId, SEED_ZONES.HUMANITIES))
    await client.fetchQuery(evaluationSettingsQueryOptions())
    const html = render()
    expect(html).toContain('폐기 점수')
    expect(html).not.toContain('점수가 높을수록')
    expect(html).toContain('잠정 점수')
    // 카드 아래 한 줄: 최근 대출, 복본 수, 발행 연도
    expect(html).toMatch(/최근 3년 대출 0회 · 복본 3권 · \d{4}년 발행/)
    expect(html).toContain('검토 전')
    for (const label of ['폐기 대상으로 선정', '유지 (폐기 대상 제외)', '조치 보류 (재검토)']) expect(html).toContain(label)
    expect(html).toMatch(/<button type="submit" class="disposal-decision-submit" disabled="">조치 결과 저장<\/button>/)
    // 세부 근거는 이 회차·도서의 세부 근거 화면으로 가는 링크다.
    expect(html).toContain(`href="/shelf/evidence/${SESSION}/${candidate.bookId}"`)
    expect(html).toContain('세부 근거')
    expect(html).not.toContain('준비 중')
  })

  it('저장된 조치가 있으면 그 조치를 고른 채로 시작하고 배지에 보여 준다', async () => {
    resetDisposalDecisionStore([
      { id: 1, sessionId: SESSION, bookId: candidate.bookId, decision: 'HOLD', memo: '재확인', decidedBy: 1, decidedAt: '2026-11-10T09:00:00' },
    ])
    const detail = await client.fetchQuery(bookEvaluationQueryOptions(SESSION, candidate.bookId))
    await client.fetchQuery(disposalDecisionOfQueryOptions(detail.composite.evaluationId, SEED_ZONES.HUMANITIES))
    const html = render()
    expect(html).toContain('조치 보류</span>')
    expect(html).toMatch(/checked="" value="HOLD"/)
    expect(html).toContain('재확인')
    expect(html).toContain('마지막 조치: 2026.11.10')
  })
})
