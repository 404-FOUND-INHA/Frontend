import './scanDetail.css'

interface ScanPermissionNoticeProps {
  busy: boolean
  onRetry: () => void
  /** 기본 문구는 사서 전용 기능을 숨긴 경우다. */
  message?: string
}

/** 권한 확인에 실패했음을 알리고 다시 확인한다. */
export default function ScanPermissionNotice({
  busy,
  onRetry,
  message = '권한을 확인하지 못해 사서 기능을 표시하지 않습니다.',
}: ScanPermissionNoticeProps) {
  return (
    <div className="scan-detail-notice" role="alert">
      <span>{message}</span>
      <button type="button" className="scan-detail-btn" disabled={busy} onClick={onRetry}>
        {busy ? '확인 중…' : '다시 시도'}
      </button>
    </div>
  )
}
