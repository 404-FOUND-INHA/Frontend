import { Link } from 'react-router-dom'
import { ChevronRightIcon } from '@/components/common/icons'
import { callNumberText, lifecycleLabels, loanLabels } from '@/pages/books/bookText'
import { formatSessionDate, formatSessionLocation, SESSION_STATUS_LABEL } from '@/pages/scan/scanListView'
import { FROM_LIST_STATE, SCAN_NAV_ENABLED, scanPaths } from '@/pages/scan/scanPaths'
import type { CatalogItem } from '@/types/bookCatalog'
import type { ScanSessionResponse } from '@/types/scan/api'

export function SessionTable({ sessions }: { sessions: ScanSessionResponse[] }) {
  return (
    <table className="records session-records" aria-label="장서점검 기록">
      <colgroup>
        <col /><col style={{ width: '28%' }} /><col style={{ width: '15%' }} />
        <col style={{ width: '19%' }} /><col className="records-arrow" />
      </colgroup>
      <thead>
        <tr><th>점검 회차명</th><th>자료실</th><th>상태</th><th>점검 일자</th><th aria-label="상세" /></tr>
      </thead>
      <tbody>
        {sessions.map(session => (
          <tr key={session.id}>
            <th scope="row">
              {SCAN_NAV_ENABLED.detail
                ? <Link to={scanPaths.detail(session.id)} state={FROM_LIST_STATE}>{session.sessionName}</Link>
                : session.sessionName}
            </th>
            <td>{formatSessionLocation(session) ?? '—'}</td>
            <td><span className="session-status" data-status={session.status}>{SESSION_STATUS_LABEL[session.status]}</span></td>
            <td>{formatSessionDate(session) ?? '—'}</td>
            <td>{SCAN_NAV_ENABLED.detail && <ChevronRightIcon size={17} />}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function CatalogTable({ books }: { books: CatalogItem[] }) {
  return (
    <table className="records book-records" aria-label="전체 도서">
      <colgroup>
        <col /><col style={{ width: '18%' }} /><col style={{ width: '15%' }} />
        <col style={{ width: '10%' }} /><col style={{ width: '11%' }} /><col style={{ width: '14%' }} />
        <col className="records-arrow" />
      </colgroup>
      <thead>
        <tr><th>도서명</th><th>청구기호</th><th>등록번호</th><th>발행연도</th><th>서가</th><th>상태</th><th aria-label="상세" /></tr>
      </thead>
      <tbody>
        {books.map(book => (
          <tr key={book.id}>
            <th scope="row"><Link to={`/books/${book.id}`}>{book.title}</Link></th>
            <td>{callNumberText(book)}</td>
            <td>{book.registrationNo}</td>
            <td>{book.publishedYear ?? '—'}</td>
            <td>{book.shelfCode ?? '미지정'}</td>
            <td>
              {book.disposal && <span data-state={book.disposal}>{book.disposal === 'CANDIDATE' ? '폐기 후보' : '폐기 확정'}</span>}
              {book.lifecycleStatus !== 'NORMAL' && <span data-state={book.lifecycleStatus}>{lifecycleLabels[book.lifecycleStatus]}</span>}
              {(book.loanStatus !== 'AVAILABLE' || (book.lifecycleStatus === 'NORMAL' && !book.disposal)) &&
                <span data-state={book.loanStatus}>{loanLabels[book.loanStatus]}</span>}
            </td>
            <td><ChevronRightIcon size={17} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
