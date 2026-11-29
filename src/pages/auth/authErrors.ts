import { ERROR_CODE, isApiError } from '@/api/ApiError'

// 로그인·회원가입 오류 문구(순수 함수). Backend 메시지를 그대로 쓰지 않고 화면 문구를 정한다.

export const AUTH_ERROR_TEXT = {
  invalidCredentials: '이메일 또는 비밀번호가 올바르지 않아요.',
  emailDuplicated: '이미 가입된 이메일이에요.',
  zoneNotFound: '선택한 자료실을 찾을 수 없어요. 다시 선택해주세요.',
  invalidInput: '입력한 내용을 다시 확인해주세요.',
  network: '서버에 연결할 수 없어요. 네트워크를 확인한 뒤 다시 시도해주세요.',
  generic: '요청을 처리하지 못했어요. 잠시 후 다시 시도해주세요.',
} as const

export function loginErrorText(error: unknown): string {
  if (!isApiError(error)) return AUTH_ERROR_TEXT.network
  return error.code === ERROR_CODE.INVALID_CREDENTIALS ? AUTH_ERROR_TEXT.invalidCredentials : AUTH_ERROR_TEXT.generic
}

/** 회원가입 오류. field가 있으면 그 입력 아래에, 없으면 폼 아래에 보여 준다. */
export function signupErrorText(error: unknown): { field?: 'email' | 'room'; text: string } {
  if (!isApiError(error)) return { text: AUTH_ERROR_TEXT.network }
  switch (error.code) {
    case ERROR_CODE.EMAIL_DUPLICATED:
      return { field: 'email', text: AUTH_ERROR_TEXT.emailDuplicated }
    case ERROR_CODE.ZONE_NOT_FOUND:
      return { field: 'room', text: AUTH_ERROR_TEXT.zoneNotFound }
    case ERROR_CODE.INVALID_INPUT:
      return { text: AUTH_ERROR_TEXT.invalidInput }
    default:
      return { text: AUTH_ERROR_TEXT.generic }
  }
}
