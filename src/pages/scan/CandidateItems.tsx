import type { MouseEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ChevronRightIcon } from '@/components/common/icons'
import { shelfPaths } from '@/pages/shelf/shelfPaths'
import type { EvaluationItem } from '@/types/scan/evaluation'
import type { MissingCandidateResponse } from '@/types/scan/missingCandidate'
import { MISSING_STATUS_LABEL, formatScore, formatShelfCode } from './scanResultsView'
import './scanResults.css'

// 후보 목록 시트의 항목. 응답에 있는 값만 표시한다.

function Fields({ rows }: { rows: [label: string, value: string][] }) {
  return (
    <dl className="scan-candidate-fields">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function MissingCandidateItem({ candidate }: { candidate: MissingCandidateResponse }) {
  const { book, expectedShelfCode, consecutiveMissingCount, status } = candidate
  return (
    <li className="scan-candidate">
      <p className={`scan-candidate-status scan-candidate-status--${status.toLowerCase().replaceAll('_', '-')}`}>
        <span className="scan-sr-only">확인 상태: </span>
        {MISSING_STATUS_LABEL[status]}
      </p>
      <Fields
        rows={[
          ['도서명', book.title],
          ['등록번호', book.registrationNo],
          ['청구기호', book.callNumber],
          ['예상 서가', formatShelfCode(expectedShelfCode)],
          ['연속 미발견', `${consecutiveMissingCount}회`],
        ]}
      />
    </li>
  )
}

/** 폐기 검토 후보 목록을 열어 둔 채 세부 근거 화면으로 갔다가 돌아왔다는 표시(회차 상세의 history state) */
export const REOPEN_DISPOSAL_LIST = 'reopenDisposalList'

export function DisposalCandidateItem({ item, sessionId }: { item: EvaluationItem; sessionId: number }) {
  const navigate = useNavigate()
  const location = useLocation()
  // 서가 상세의 「세부 근거」와 같은 화면이다. 평가 상세는 이 화면에서 도서를 골랐을 때만 조회한다.
  const evidencePath = shelfPaths.disposalEvidence(sessionId, item.bookId)
  const open = async (event: MouseEvent<HTMLAnchorElement>) => {
    // 새 탭 열기 등 브라우저 기본 동작은 그대로 둔다.
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    // 뒤로 오면 후보 목록이 열린 채로 보이도록 지금 화면의 기록에 표시를 남긴다.
    const here = `${location.pathname}${location.search}`
    // 이동이 끝난 뒤에 다음 이동을 시작한다. 연달아 부르면 앞의 기록 변경이 취소된다.
    await navigate(here, { replace: true, state: { ...(location.state as object | null), [REOPEN_DISPOSAL_LIST]: true } })
    await navigate(evidencePath)
  }
  return (
    <li className="scan-candidate">
      <p className="scan-result-badge">폐기 검토 후보</p>
      <Fields
        rows={[
          ['도서명', item.title],
          ['등록번호', item.registrationNo],
          ['청구기호', item.callNumber],
          ['종합 평가 점수', formatScore(item.finalScore)],
          ['현재 서가', formatShelfCode(item.shelf?.shelfCode)],
        ]}
      />
      <div className="scan-candidate-foot">
        <Link to={evidencePath} className="scan-evidence-btn" onClick={open}>
          평가 근거 보기
          <ChevronRightIcon size={14} />
        </Link>
      </div>
    </li>
  )
}
