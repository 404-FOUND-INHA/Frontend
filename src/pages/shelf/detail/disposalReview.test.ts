import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bookEvaluationQueryOptions, disposalDecisionOfQueryOptions } from '@/hooks/disposal/useDisposalReview'
import { evaluationSettingsQueryOptions } from '@/hooks/evaluation/useEvaluationSettings'
import { evaluationStatusQueryOptions } from '@/hooks/scan/useEvaluationStatus'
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

  async function loaded() {
    const detail = await client.fetchQuery(bookEvaluationQueryOptions(SESSION, candidate.bookId))
    await client.fetchQuery(disposalDecisionOfQueryOptions(detail.composite.evaluationId, SEED_ZONES.HUMANITIES))
    await client.fetchQuery(evaluationSettingsQueryOptions())
    await client.fetchQuery(evaluationStatusQueryOptions(SESSION))
    return render()
  }
  const saveButton = /<button type="submit" class="[^"]*action-save" disabled="">조치 완료<\/button>/

  it('점수와 두 가지 조치 선택지를 보여 주고 고르기 전에는 저장할 수 없다 (mock은 사서)', async () => {
    const html = await loaded()
    expect(html).toContain('폐기 점수')
    // 점수 카드(팀원 구현): 잠정 점수, 카드 아래 한 줄(최근 대출, 복본 수, 발행 연도), 세부 근거 링크
    expect(html).not.toContain('점수가 높을수록')
    expect(html).toContain('잠정 점수')
    expect(html).toMatch(/최근 3년 대출 0회 · 복본 3권 · \d{4}년 발행/)
    expect(html).toContain(`href="/shelf/evidence/${SESSION}/${candidate.bookId}"`)
    // 조치(이번 구현): 선정·유지 두 가지, 보류 없음, 고르기 전에는 저장할 수 없다
    for (const label of ['폐기 대상으로 선정', '유지 (폐기 대상 제외)']) expect(html).toContain(label)
    expect(html).not.toContain('조치 보류')
    expect(html).not.toContain('checked')
    expect(html).toMatch(saveButton)
    expect(html).toContain('세부 근거')
    expect(html).not.toContain('준비 중')
  })

  it.each([
    ['DISPOSE', '폐기 대상 선정', '도서를 제적하지는 않습니다.'],
    ['KEEP', '유지', '폐기 검토 표시를 해제합니다.'],
  ] as const)('%s 결정은 조치 기록(조치자·일시·메모)으로 보여 주고 수정할 수 있다', async (decision, label, note) => {
    resetDisposalDecisionStore([
      { id: 1, sessionId: SESSION, bookId: candidate.bookId, decision, memo: '확인함', decidedBy: 1, decidedAt: '2026-11-10T09:00:00' },
    ])
    const text = (await loaded()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
    expect(text).toContain(`조치 기록 조치 결과 ${label} 조치자 김사서 조치 일시 2026.11.10 09:00 조치 메모 확인함`)
    expect(text).toContain(note)
    expect(text).toContain('조치 수정')
    expect(text).not.toContain('조치 완료')
  })

  it('이전의 조치 보류는 기록으로 보여 주고 선정이나 유지를 다시 고르게 한다', async () => {
    resetDisposalDecisionStore([
      { id: 1, sessionId: SESSION, bookId: candidate.bookId, decision: 'HOLD', memo: '재확인', decidedBy: 1, decidedAt: '2026-11-10T09:00:00' },
    ])
    const html = await loaded()
    expect(html).toContain('이전 조치 기록')
    expect(html).toContain('조치 보류')
    expect(html).toContain('재확인')
    expect(html).not.toMatch(/checked=""/)
    expect(html).toMatch(saveButton)
  })
})
