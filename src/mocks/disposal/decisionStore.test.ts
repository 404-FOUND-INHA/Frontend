import { describe, expect, it } from 'vitest'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import { SEED_SESSION_IDS, SEED_ZONES, createSeedData } from '@/mocks/scan/seed'
import type { DisposalDecision } from '@/types/disposal/decision'
import { SEED_DECISIONS, createDisposalDecisionStore } from './decisionStore'

const data = createSeedData()
const store = () => createDisposalDecisionStore(SEED_DECISIONS)

describe('폐기 조치 조회', () => {
  it('시드 조치는 모두 그 회차의 폐기 검토 후보다', () => {
    for (const d of SEED_DECISIONS) {
      const evaluation = data.evaluations.find((e) => e.sessionId === d.sessionId && e.bookId === d.bookId)
      expect(evaluation?.candidateStatus).toBe('DISPOSAL_REVIEW')
    }
  })

  it('조치 종류로 거르고 최근 조치 순이다', () => {
    const page = store().list(data, { decision: 'DISPOSE' })
    expect(page.totalElements).toBe(6)
    expect(page.content.every((d) => d.decision === 'DISPOSE')).toBe(true)
    const times = page.content.map((d) => d.decidedAt)
    expect(times).toEqual([...times].sort().reverse())
  })

  it('도서·회차·평가 정보를 현재 데이터에서 채운다', () => {
    const [first] = store().list(data, { decision: 'DISPOSE', size: 1 }).content
    const book = data.books.find((b) => b.id === first.bookId)!
    expect(first).toMatchObject({
      sessionId: SEED_SESSION_IDS.COMPLETED_LATEST,
      sessionName: '2026년 1학기 정기 장서점검',
      title: book.title,
      callNumber: book.callNumber,
      decidedBy: 1,
    })
    expect(first.finalScore).toBeGreaterThan(0)
    expect(first.shelf?.zone).toBe(SEED_ZONES.HUMANITIES)
  })

  it('자료실(회차의 자료실)로 거른다. 앞뒤 공백은 무시하고 다른 자료실은 0건이다', () => {
    expect(store().list(data, { zone: ` ${SEED_ZONES.HUMANITIES} ` }).totalElements).toBe(SEED_DECISIONS.length)
    expect(store().list(data, { zone: SEED_ZONES.SOCIAL }).totalElements).toBe(0)
  })

  it('페이지를 나누고 size는 1~100으로 보정한다', () => {
    const page = store().list(data, { size: 4, page: 2 })
    expect(page).toMatchObject({ page: 2, size: 4, totalElements: 10, totalPages: 3 })
    expect(page.content).toHaveLength(2)
    expect(store().list(data, { size: 0 }).size).toBe(1)
    expect(store().list(data, { size: 500 }).size).toBe(100)
    expect(store().list(data, { page: -1 }).page).toBe(0)
  })

  it.each([
    [{ decision: 'DELETE' as DisposalDecision }, 'decision'],
    [{ page: 0.5 }, 'page'],
    [{ size: 1.5 }, 'size'],
  ])('잘못된 조건 %o는 COMMON_001이다', (params, field) => {
    let error: unknown
    try {
      store().list(data, params)
    } catch (e) {
      error = e
    }
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 400, code: ERROR_CODE.INVALID_INPUT, errors: [{ field }] })
  })
})
