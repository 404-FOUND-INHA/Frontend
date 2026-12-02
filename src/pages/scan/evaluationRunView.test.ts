import { describe, expect, it } from 'vitest'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import type { EvaluationRunStatus, EvaluationStatusResponse } from '@/types/scan/evaluationRun'
import { disposalGateOf, evaluationErrorText, progressOf, retryErrorText } from './evaluationRunView'

const status = (run: EvaluationRunStatus): EvaluationStatusResponse => ({ status: run }) as EvaluationStatusResponse

describe('진행률', () => {
  it('처리 권수 / 전체 권수다. 성공 권수와 섞지 않는다', () => {
    expect(progressOf({ totalBooks: 8, processedBooks: 3 })).toEqual({ ratio: 0.375, percent: 37 })
    expect(progressOf({ totalBooks: 8, processedBooks: 8 })).toEqual({ ratio: 1, percent: 100 })
  })

  it('전체 권수를 모르면 진행률을 만들지 않고, 범위를 벗어난 값은 보정한다', () => {
    expect(progressOf({ totalBooks: 0, processedBooks: 0 })).toEqual({ ratio: null, percent: null })
    expect(progressOf({ totalBooks: 4, processedBooks: 9 }).ratio).toBe(1)
    expect(progressOf({ totalBooks: 4, processedBooks: -1 }).ratio).toBe(0)
  })
})

describe('오류 메시지 정리', () => {
  it('사용자가 읽을 수 있는 메시지는 그대로 보이고 길면 줄인다', () => {
    expect(evaluationErrorText('평가 서비스에 연결하지 못했습니다.')).toBe('평가 서비스에 연결하지 못했습니다.')
    expect(evaluationErrorText('가'.repeat(300))).toHaveLength(121)
  })

  it.each([
    'java.lang.NullPointerException: x',
    'org.springframework.dao.DataIntegrityViolationException',
    'could not execute statement; SQL [n/a]',
    null,
    '   ',
  ])('기술 정보나 빈 값은 일반 문구로 바꾼다: %s', (message) => {
    expect(evaluationErrorText(message)).toBe('가치평가 중 문제가 생겼습니다. 다시 시도해 주세요.')
  })
})

describe('폐기 조치 허용', () => {
  it.each<[EvaluationRunStatus, boolean]>([
    ['COMPLETED', true],
    ['NOT_STARTED', true],
    ['PENDING', false],
    ['RUNNING', false],
    ['PARTIALLY_FAILED', false],
    ['FAILED', false],
  ])('%s: 허용 %s', (run, allowed) => {
    expect(disposalGateOf({ data: status(run), isError: false }).allowed).toBe(allowed)
  })

  it('상태를 아직 받지 못했거나 조회에 실패하면 저장하지 않고 이유를 구분한다', () => {
    expect(disposalGateOf({ data: undefined, isError: false })).toMatchObject({ allowed: false, kind: 'checking' })
    expect(disposalGateOf({ data: undefined, isError: true })).toMatchObject({ allowed: false, kind: 'unknown' })
  })

  it('이유를 알려 준다', () => {
    const text = (run: EvaluationRunStatus) => {
      const gate = disposalGateOf({ data: status(run), isError: false })
      return gate.allowed ? '' : gate.text
    }
    expect(text('RUNNING')).toContain('진행 중')
    expect(text('PARTIALLY_FAILED')).toContain('일부 도서')
    expect(text('FAILED')).toContain('실패')
  })
})

describe('재시도 오류 안내', () => {
  const api = (status: number, code: string) => new ApiError(status, { code, message: 'x', errors: [] })

  it.each([
    [ERROR_CODE.EVALUATION_RUN_IN_PROGRESS, '진행 중'],
    [ERROR_CODE.EVALUATION_JEV_IN_PROGRESS, '진행 중'],
    [ERROR_CODE.EVALUATION_ALREADY_COMPLETED, '이미 가치평가가 완료'],
    [ERROR_CODE.EVALUATION_LOCKED_BY_DISPOSAL, '폐기 조치가 저장된 회차'],
    [ERROR_CODE.EVALUATION_JEV_NOT_CONFIGURED, '설정되어 있지 않아'],
    [ERROR_CODE.EVALUATION_SESSION_NOT_COMPLETED, '확정된 회차만'],
    [ERROR_CODE.FORBIDDEN, '사서만'],
  ])('%s', (code, text) => {
    expect(retryErrorText(api(409, code))).toContain(text)
  })

  it('응답을 받지 못했으면 시작됐는지 모른다고 알린다', () => {
    expect(retryErrorText(new Error('timeout'))).toContain('확인하지 못했습니다')
  })
})
