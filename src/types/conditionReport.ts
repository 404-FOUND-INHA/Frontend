// 도서 오손 기록 API(GET·POST /api/books/{bookId}/condition-reports)의 DTO 타입.
// 필드명, 타입, nullable 여부는 Backend 코드(origin/main 0cd1628)를 따른다. 수정·삭제 API와 중복 방지는 없다.

export type ConditionType = 'STAIN' | 'TORN' | 'WATER_DAMAGE' | 'BINDING_DAMAGE'

export type ConditionSeverity = 'LOW' | 'MEDIUM' | 'HIGH'

export interface ConditionReportResponse {
  id: number
  bookId: number
  /** 회차 없이 기록했거나 그 회차가 삭제됐으면 null */
  scanSessionId: number | null
  reporterId: number
  reporterName: string | null
  conditionType: ConditionType
  severity: ConditionSeverity
  note: string | null
  imageUrl: string | null
  reportedAt: string
}

export interface ConditionReportCreateRequest {
  conditionType: ConditionType
  severity: ConditionSeverity
  scanSessionId?: number | null
  /** 최대 2000자 */
  note?: string | null
  /** http 또는 https 주소, 최대 500자 */
  imageUrl?: string | null
}
