// 회차 삭제 거절 코드(Backend ErrorCode). 실제 API와 Mock 저장소가 함께 쓴다.
// ApiError.ts의 목록은 다른 작업(PR #22)도 바꾸고 있어 여기에 둔다.

/** 확정된 회차는 삭제할 수 없다. */
export const SCAN_SESSION_NOT_DELETABLE_CODE = 'SCAN_011'
/** 확정 전 회차에 있어서는 안 되는 결과(소재불명 후보·평가 결과)가 있어 삭제할 수 없다. */
export const SCAN_SESSION_HAS_DEPENDENT_RESULTS_CODE = 'SCAN_012'
