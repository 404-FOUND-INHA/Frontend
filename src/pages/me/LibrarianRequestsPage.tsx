import { useState } from 'react'
import Page from '@/components/common/Page'
import { useLibrarianRequests, useReviewLibrarianRequest } from '@/hooks/auth/librarianRequests'
import { useMe } from '@/hooks/auth/useMe'
import type { LibrarianRequestDecision, UserResponse } from '@/types/auth'
import ReviewDialog from './ReviewDialog'
import { formatDate, isForbidden, reviewDoneText, reviewErrorText } from './meView'
import { useBack } from './useBack'
import './me.css'

/** 사서 권한 신청 승인 요청(사서 전용) */
export default function LibrarianRequestsPage() {
  const back = useBack('/me')
  const me = useMe()

  let body
  if (me.data) {
    body =
      me.data.role === 'LIBRARIAN' ? (
        <RequestList />
      ) : (
        <p className="me-state">사서만 볼 수 있는 화면이에요.</p>
      )
  } else if (me.isError) {
    body = (
      <div className="me-state">
        <p>내 정보를 불러오지 못했습니다</p>
        <button type="button" className="me-retry" disabled={me.isFetching} onClick={() => void me.refetch()}>
          {me.isFetching ? '불러오는 중…' : '다시 시도'}
        </button>
      </div>
    )
  } else {
    body = <p className="me-state">불러오는 중…</p>
  }

  return (
    <Page title="사서 승인 요청" tone="gray" onBack={back} profile={false}>
      {body}
    </Page>
  )
}

interface Target {
  user: UserResponse
  decision: LibrarianRequestDecision
}

type Notice = { tone: 'done' | 'error'; text: string }

function RequestList() {
  const requests = useLibrarianRequests(true)
  const review = useReviewLibrarianRequest()
  const [target, setTarget] = useState<Target | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)

  const confirm = () => {
    if (!target || review.isPending) return
    const { user, decision } = target
    review.mutate(
      { userId: user.id, decision },
      {
        onSuccess: () => setNotice({ tone: 'done', text: reviewDoneText(user.name, decision) }),
        onError: (error) => setNotice({ tone: 'error', text: reviewErrorText(error) }),
        onSettled: () => setTarget(null),
      },
    )
  }

  const open = (user: UserResponse, decision: LibrarianRequestDecision) => {
    setNotice(null)
    setTarget({ user, decision })
  }

  if (!requests.data) {
    if (requests.isError) {
      return (
        <div className="me-state">
          {isForbidden(requests.error) ? (
            <p>사서 권한이 확인되지 않았어요. 다시 로그인한 뒤 시도해 주세요.</p>
          ) : (
            <>
              <p>승인 요청을 불러오지 못했습니다</p>
              <button type="button" className="me-retry" disabled={requests.isFetching} onClick={() => void requests.refetch()}>
                {requests.isFetching ? '불러오는 중…' : '다시 시도'}
              </button>
            </>
          )}
        </div>
      )
    }
    return <p className="me-state">불러오는 중…</p>
  }

  return (
    <div className="me">
      <p className="me-lead">
        사서 권한을 신청한 근로생이에요. 승인하면 그 사용자가 다시 로그인했을 때 사서 권한이 적용돼요.
      </p>

      <div aria-live="polite">
        {notice && (
          <p className={`me-notice me-notice--${notice.tone}`} role={notice.tone === 'error' ? 'alert' : undefined}>
            {notice.text}
          </p>
        )}
      </div>

      {requests.data.length === 0 ? (
        <p className="me-empty">승인을 기다리는 신청이 없어요.</p>
      ) : (
        <ul className="me-requests" aria-label={`승인 대기 ${requests.data.length}건`}>
          {requests.data.map((user) => (
            <li key={user.id} className="me-card me-request">
              <div className="me-request-main">
                <p className="me-request-name">{user.name}</p>
                <p className="me-request-email">{user.email}</p>
                <p className="me-request-meta">
                  {user.zone ?? '담당 자료실 없음'}
                  {formatDate(user.librarianRequestedAt) && ` · ${formatDate(user.librarianRequestedAt)} 신청`}
                </p>
              </div>
              <div className="me-request-actions">
                <button
                  type="button"
                  className="me-btn me-btn--ghost"
                  disabled={review.isPending}
                  aria-label={`${user.name} 반려`}
                  onClick={() => open(user, 'REJECT')}
                >
                  반려
                </button>
                <button
                  type="button"
                  className="me-btn me-btn--primary"
                  disabled={review.isPending}
                  aria-label={`${user.name} 승인`}
                  onClick={() => open(user, 'APPROVE')}
                >
                  승인
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {target && (
        <ReviewDialog
          user={target.user}
          decision={target.decision}
          pending={review.isPending}
          onCancel={() => setTarget(null)}
          onConfirm={confirm}
        />
      )}
    </div>
  )
}
