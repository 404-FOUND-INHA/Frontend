import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bookEvaluationQueryOptions } from '@/hooks/disposal/useDisposalReview'
import { evaluationSettingsQueryOptions } from '@/hooks/evaluation/useEvaluationSettings'
import { resetEvaluationSettingsStore } from '@/mocks/evaluation/settingsStore'
import { SEED_SESSION_IDS, createSeedData } from '@/mocks/scan/seed'
import { resetScanStore } from '@/mocks/scan/store'
import DisposalEvidencePage from './DisposalEvidencePage'
import { shelfPaths } from '../shelfPaths'

// 폐기 후보 세부 근거 화면을 정적 마크업으로 확인한다.

const SESSION = SEED_SESSION_IDS.COMPLETED_LATEST
const data = createSeedData()
const candidate = data.evaluations.find((e) => e.sessionId === SESSION && e.candidateStatus === 'DISPOSAL_REVIEW')!
let client: QueryClient

beforeEach(() => {
  resetScanStore()
  resetEvaluationSettingsStore()
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })
})
afterEach(() => client.clear())

const render = (path: string) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        MemoryRouter,
        { initialEntries: [path] },
        createElement(
          Routes,
          null,
          createElement(Route, { path: '/shelf/evidence/:sessionId/:bookId', element: createElement(DisposalEvidencePage) }),
        ),
      ),
    ),
  )

describe('폐기 후보 세부 근거 화면', () => {
  it('주소', () => {
    expect(shelfPaths.disposalEvidence(5, 293)).toBe('/shelf/evidence/5/293')
  })

  it('불러오기 전에는 불러오는 중, 주소가 잘못되면 안내를 보여 준다', () => {
    expect(render(shelfPaths.disposalEvidence(SESSION, candidate.bookId))).toContain('불러오는 중')
    expect(render('/shelf/evidence/abc/def')).toContain('잘못된 주소입니다')
  })

  it('도서 정보·종합 점수·기준 대비·지표별 점수·반영 비중과 근거를 보여 준다', async () => {
    const detail = await client.fetchQuery(bookEvaluationQueryOptions(SESSION, candidate.bookId))
    await client.fetchQuery(evaluationSettingsQueryOptions())
    const html = render(shelfPaths.disposalEvidence(SESSION, candidate.bookId))

    expect(html).toContain('폐기 후보 세부 근거')
    expect(html).toContain('폐기 후보 도서')
    expect(html).toContain(detail.book.title)
    expect(html).toContain(detail.book.registrationNo)
    expect(html).toContain('종합 AI 폐기 점수')
    expect(html).toMatch(/기준 60점 대비 [+-]\d+(\.\d)?점 (초과|미달)/)
    expect(html).toContain('/ 100점')
    expect(html).toContain(`${detail.contributions.length}대 평가 지표별 점수`)
    expect(html).toContain('가중합산')
    expect(html).toContain('평가 기준선(60점) 초과 시 폐기 위험도도 상승')
    expect(html).toContain('반영 비중 및 평가 근거')
    for (const name of ['수요성', '중복성', '희소성', '내용 유효성']) expect(html).toContain(`>${name}<`)
    expect(html).toContain('20% 반영')
    expect(html).toContain('최근 3년 대출 0건')
    expect(html).toContain('AI 평가')
    // 그래프는 막대 값을 접근 가능한 설명으로도 준다.
    expect(html).toMatch(/aria-label="평가 지표별 점수: 수요성 \d+(\.\d)?점/)
  })
})
