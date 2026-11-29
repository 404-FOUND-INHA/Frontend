import { describe, expect, it } from 'vitest'
import { ApiError, ERROR_CODE } from '@/api/ApiError'
import { AUTH_ERROR_TEXT, loginErrorText, signupErrorText } from './authErrors'

const apiError = (status: number, code: string) => new ApiError(status, { code, message: 'x', errors: [] })

describe('로그인 오류 문구', () => {
  it('자격 증명 오류, 그 밖의 서버 오류, 네트워크 오류를 구분한다', () => {
    expect(loginErrorText(apiError(401, ERROR_CODE.INVALID_CREDENTIALS))).toBe(AUTH_ERROR_TEXT.invalidCredentials)
    expect(loginErrorText(apiError(500, ERROR_CODE.INTERNAL_SERVER_ERROR))).toBe(AUTH_ERROR_TEXT.generic)
    expect(loginErrorText(new Error('Network Error'))).toBe(AUTH_ERROR_TEXT.network)
  })
})

describe('회원가입 오류 문구', () => {
  it('이메일 중복과 자료실 오류는 해당 입력 아래에 보여 준다', () => {
    expect(signupErrorText(apiError(409, ERROR_CODE.EMAIL_DUPLICATED))).toEqual({ field: 'email', text: AUTH_ERROR_TEXT.emailDuplicated })
    expect(signupErrorText(apiError(400, ERROR_CODE.ZONE_NOT_FOUND))).toEqual({ field: 'room', text: AUTH_ERROR_TEXT.zoneNotFound })
  })

  it('입력 오류·서버 오류·네트워크 오류는 폼 아래에 보여 준다', () => {
    expect(signupErrorText(apiError(400, ERROR_CODE.INVALID_INPUT))).toEqual({ text: AUTH_ERROR_TEXT.invalidInput })
    expect(signupErrorText(apiError(500, ERROR_CODE.INTERNAL_SERVER_ERROR))).toEqual({ text: AUTH_ERROR_TEXT.generic })
    expect(signupErrorText(new Error('x'))).toEqual({ text: AUTH_ERROR_TEXT.network })
  })
})
