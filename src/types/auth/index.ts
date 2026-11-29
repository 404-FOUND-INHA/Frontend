// 인증·사용자 API의 DTO 타입. 필드명, nullable 여부는 Backend(AuthController, UserController)의 record 정의를 따른다.

export type UserRole = 'LIBRARIAN' | 'STUDENT_WORKER'
export type UserStatus = 'ACTIVE' | 'WITHDRAWN'
/** 사서 권한 신청 상태. 신청하지 않았으면 null */
export type LibrarianRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED'
/** 사서 권한 신청 처리 (PUT /api/users/{userId}/librarian-request) */
export type LibrarianRequestDecision = 'APPROVE' | 'REJECT'

export interface LoginRequest {
  email: string
  password: string
}

export interface TokenResponse {
  accessToken: string
  refreshToken: string
  tokenType: string
  /** Access Token 유효 시간(초) */
  expiresIn: number
}

/** 회원가입 요청. requestedRole을 생략하면 근로생, 'LIBRARIAN'이면 근로생으로 가입하고 사서 승인을 기다린다. */
export interface SignupRequest {
  email: string
  password: string
  name: string
  requestedRole?: UserRole
  /** 담당 자료실. 생략하면 지정하지 않는다. */
  zone?: string
}

export interface UserResponse {
  id: number
  email: string
  name: string
  role: UserRole
  status: UserStatus
  lastLoginAt: string | null
  createdAt: string
  zone: string | null
  librarianRequestStatus: LibrarianRequestStatus | null
  librarianRequestedAt: string | null
}
