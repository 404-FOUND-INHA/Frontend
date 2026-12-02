import { describe, expect, it } from 'vitest'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import { avatarInitial } from '@/components/common/avatar'
import type { DisposalDecisionResponse } from '@/types/disposal/decision'
import type { EvaluationComposite } from '@/types/evaluation/detail'
import type { EvaluationSettingsResponse } from '@/types/evaluation/settings'
import { decisionBadge, isDirty, locationText, reasonSummary, saveErrorText, scoreFactsText, scoreText, thresholdOf } from './disposalReviewView'

const composite = (profileVersion: string): EvaluationComposite => ({
  evaluationId: 1,
  finalScore: 78,
  candidateStatus: 'DISPOSAL_REVIEW',
  profileVersion,
  reason: null,
  evaluatedAt: '2026-11-09T10:00:00',
  threshold: null,
})
const settings = (profileVersion: string | null, disposalThreshold = 60) =>
  ({ profileVersion, disposalThreshold }) as EvaluationSettingsResponse
const saved = (decision: DisposalDecisionResponse['decision'], memo: string | null) =>
  ({ decision, memo }) as DisposalDecisionResponse
const apiError = (status: number, code: string) => new ApiError(status, { code, message: '', errors: [] })

describe('폐기 검토 후보 조치 표시', () => {
  it('조치 상태 배지: 조치가 없으면 검토 전', () => {
    expect(decisionBadge(null)).toBe('검토 전')
    expect(decisionBadge(saved('DISPOSE', null))).toBe('폐기 확정')
    expect(decisionBadge(saved('HOLD', null))).toBe('조치 보류')
  })

  it('점수는 정수면 그대로, 아니면 소수 첫째 자리까지', () => {
    expect(scoreText(78)).toBe('78')
    expect(scoreText(82.5)).toBe('82.5')
    expect(scoreText(57.04)).toBe('57.0')
  })

  it('기준 점수는 평가에 쓴 설정 버전이 지금 설정과 같을 때만 보여 준다', () => {
    expect(thresholdOf(composite('v1'), settings('v1', 65))).toBe(65)
    expect(thresholdOf(composite('default'), settings(null))).toBe(60)
    expect(thresholdOf(composite('v1'), settings('v2'))).toBeNull()
    expect(thresholdOf(composite('v1'), undefined)).toBeNull()
  })

  it('Backend가 알려 준 기준 점수가 있으면 지금 설정이 달라도 그 값을 쓴다', () => {
    expect(thresholdOf({ ...composite('v1'), threshold: 55 }, settings('v2', 70))).toBe(55)
    expect(thresholdOf({ ...composite('v1'), threshold: 55 }, undefined)).toBe(55)
  })

  it('점수 카드 한 줄: 최근 대출, 복본 수, 발행 연도. 모르는 항목은 뺀다', () => {
    const book = { publishedYear: 2008 }
    const facts = { recentLoanYears: 5, recentLoanCount: 0, copyCount: 3 }
    expect(scoreFactsText({ facts, book })).toBe('최근 5년 대출 0회 · 복본 3권 · 2008년 발행')
    expect(scoreFactsText({ facts, book: { publishedYear: null } })).toBe('최근 5년 대출 0회 · 복본 3권')
    expect(scoreFactsText({ facts: null, book })).toBe('2008년 발행')
    expect(scoreFactsText({ facts: null, book: { publishedYear: null } })).toBeNull()
  })

  it('선정 근거 요약: 기여도가 가장 큰 평가축 줄, 없으면 첫 줄', () => {
    const reason = '종합 점수 78.00점으로 기준 점수 60.00점 이상이라 폐기 검토 후보입니다. (평가 설정 v1)\n기여도가 가장 큰 평가축: 수요성 28.70점\n- 수요성 82.00점 × 0.35 = 28.70점'
    expect(reasonSummary(reason)).toBe('가장 큰 영향: 수요성 28.70점')
    expect(reasonSummary('첫 줄\n- 수요성 점수 없음')).toBe('첫 줄')
    expect(reasonSummary(null)).toBeNull()
    expect(reasonSummary('  \n ')).toBeNull()
  })

  it('위치 문구', () => {
    expect(locationText('N3-04', 3)).toBe('N3-04 · 왼쪽에서 3번째')
  })

  it('저장할 것이 있는가: 조치를 골랐고 저장된 값(메모는 앞뒤 공백 무시)과 다르다', () => {
    expect(isDirty(null, { decision: null, memo: '메모' })).toBe(false)
    expect(isDirty(null, { decision: 'KEEP', memo: '' })).toBe(true)
    expect(isDirty(saved('KEEP', null), { decision: 'KEEP', memo: '  ' })).toBe(false)
    expect(isDirty(saved('KEEP', 'a'), { decision: 'KEEP', memo: ' a ' })).toBe(false)
    expect(isDirty(saved('KEEP', 'a'), { decision: 'KEEP', memo: 'b' })).toBe(true)
    expect(isDirty(saved('KEEP', null), { decision: 'HOLD', memo: '' })).toBe(true)
  })

  it('저장 오류 문구', () => {
    expect(saveErrorText(apiError(409, ERROR_CODE.DISPOSAL_NOT_CANDIDATE))).toContain('폐기 검토 후보가 아니')
    expect(saveErrorText(apiError(409, ERROR_CODE.CONCURRENT_UPDATE))).toContain('먼저 저장')
    expect(saveErrorText(apiError(403, ERROR_CODE.FORBIDDEN))).toContain('사서만')
    expect(saveErrorText(new Error('Network Error'))).toContain('서버에 연결')
    expect(saveErrorText(apiError(500, ERROR_CODE.INTERNAL_SERVER_ERROR))).toContain('저장하지 못했습니다')
  })
})

describe('아바타', () => {
  it('이름의 첫 글자, 없으면 null', () => {
    expect(avatarInitial('김사서')).toBe('김')
    expect(avatarInitial(' jieun')).toBe('J')
    expect(avatarInitial('  ')).toBeNull()
    expect(avatarInitial(undefined)).toBeNull()
  })
})
