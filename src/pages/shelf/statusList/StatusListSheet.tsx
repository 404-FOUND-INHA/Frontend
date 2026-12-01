import { Link } from 'react-router-dom'
import { ChevronRightIcon } from '@/components/common/icons'
import { Sheet } from '../detail/ShelfSheets'
import { MARKER_LABEL } from '../shelfMapText'
import type { ShelfMarker } from '../shelfMapModel'
import { FROM_MAP_STATE } from '../shelfPaths'
import type { StatusList } from './statusListModel'
import '../detail/shelfDetail.css'
import './statusList.css'

interface StatusListSheetProps {
  marker: ShelfMarker
  /** 자료실 이름과 층 */
  roomName: string
  list: StatusList
  /** 폐기 검토 목록의 등록번호를 받지 못했는가 */
  registrationFailed?: boolean
  detailPath: (shelfId: number) => string
  onRetry: () => void
  onClose: () => void
}

/** 배치도에서 고른 상태의 도서 목록 */
export default function StatusListSheet({
  marker,
  roomName,
  list,
  registrationFailed = false,
  detailPath,
  onRetry,
  onClose,
}: StatusListSheetProps) {
  const label = MARKER_LABEL[marker]
  const count =
    list.state === 'unavailable' ? null : list.total !== null ? `${list.total}권` : list.loading ? '불러오는 중' : '권수 확인 불가'
  const failed = list.state === 'list' && list.failed
  return (
    <Sheet
      label={`${label} 도서 목록`}
      className="status-list"
      onClose={onClose}
      head={
        <>
          <span className={`shelf-swatch shelf-swatch--${marker}`} aria-hidden="true" />
          <h3 className="shelf-list-title" role="status">
            {count ? `${label} ${count}` : label}
          </h3>
        </>
      }
    >
      <p className="shelf-list-note">{roomName}</p>
      {list.state === 'unavailable' ? (
        <p className="shelf-sheet-empty">{list.message}</p>
      ) : (
        <>
          {(failed || registrationFailed) && (
            <div className="status-list-alert" role="alert">
              <p>
                {!failed
                  ? '등록번호를 불러오지 못했습니다.'
                  : list.failedShelves.length > 0
                    ? `확인하지 못한 서가: ${list.failedShelves.map((shelf) => shelf.shelfCode).join(', ')}`
                    : '도서 목록을 불러오지 못했습니다.'}
              </p>
              <button type="button" className="scan-detail-btn" onClick={onRetry}>
                다시 시도
              </button>
            </div>
          )}
          {list.loading && (
            <p className="shelf-sheet-empty" role="status">
              도서를 불러오는 중…
            </p>
          )}
          {list.total === 0 && <p className="shelf-sheet-empty">해당하는 도서가 없습니다.</p>}
          {list.items.length > 0 && (
            <ul className="shelf-list">
              {list.items.map((item) => (
                <li key={item.key}>
                  <Link to={detailPath(item.shelfId)} state={{ ...FROM_MAP_STATE, focus: item.focus }}>
                    <span className="status-list-book">
                      <strong>{item.title}</strong>
                      <span>{item.callNumber}</span>
                      <small>
                        {[
                          item.registrationNo && `등록번호 ${item.registrationNo}`,
                          `${item.shelfCode} 서가`,
                          item.note,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </span>
                    <ChevronRightIcon size={18} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Sheet>
  )
}
