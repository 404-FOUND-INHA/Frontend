import { toDisplayDate } from '@/pages/scan/scanListView'
import type { DisposalDecisionResponse } from '@/types/disposal/decision'

interface DisposedBookItemProps {
  item: DisposalDecisionResponse
  /** 회차와 검토 메모도 보여 준다(전체 목록 화면). */
  detailed?: boolean
  /** 여러 자료실을 함께 볼 때 도서의 자료실을 보여 준다. */
  showZone?: boolean
}

/** 폐기 확정 도서 한 권 */
export default function DisposedBookItem({ item, detailed = false, showZone = false }: DisposedBookItemProps) {
  return (
    <li className="home-disposed-item">
      <div className="home-disposed-main">
        <p className="home-disposed-title">{item.title}</p>
        <p className="home-disposed-meta">
          {item.callNumber}
          <span aria-hidden="true"> · </span>
          {item.shelf ? `${item.shelf.shelfCode} 서가` : '서가 미지정'}
        </p>
        {detailed && (
          <>
            <p className="home-disposed-meta">
              {showZone && item.shelf?.zone && (
                <>
                  {item.shelf.zone}
                  <span aria-hidden="true"> · </span>
                </>
              )}
              등록번호 {item.registrationNo}
              <span aria-hidden="true"> · </span>
              {item.sessionName}
            </p>
            {item.memo && <p className="home-disposed-memo">{item.memo}</p>}
          </>
        )}
      </div>
      <div className="home-disposed-side">
        {item.finalScore !== null && (
          <span className="home-disposed-score" aria-label={`폐기 점수 ${item.finalScore}점`}>
            {item.finalScore}점
          </span>
        )}
        <span className="home-disposed-date">{toDisplayDate(item.decidedAt) ?? '-'} 확정</span>
      </div>
    </li>
  )
}
