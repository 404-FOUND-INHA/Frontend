import type { ShelfLocation } from './useExpectedShelf'
import './actions.css'

/** 오배치 도서의 위치 안내. 위치를 알려 주기만 하며 도서의 위치를 바꾸지 않는다. */
export default function LocationGuide({
  observedShelfCode,
  location,
}: {
  observedShelfCode: string
  location: ShelfLocation
}) {
  const expected = {
    known: location.state === 'known' ? `${location.shelfCode} 서가` : '',
    unset: '미지정',
    loading: '확인 중',
    failed: '확인 불가',
  }[location.state]
  return (
    <div className="shelf-location" aria-label="위치 안내" role="group">
      <p>
        <span>관측 서가</span>
        <strong>{observedShelfCode} 서가</strong>
        <span aria-hidden="true">→</span>
        <span>정상 배치 서가</span>
        <strong>{expected}</strong>
      </p>
      {location.state === 'failed' && (
        <button type="button" className="scan-detail-btn" disabled={location.busy} onClick={location.retry}>
          {location.busy ? '불러오는 중…' : '다시 시도'}
        </button>
      )}
    </div>
  )
}
