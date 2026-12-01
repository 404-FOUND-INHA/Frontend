import { Link } from 'react-router-dom'
import Page from '@/components/common/Page'
import { ChevronRightIcon } from '@/components/common/icons'
import { useLibrarianRequests } from '@/hooks/auth/librarianRequests'
import { useLogout } from '@/hooks/auth/useLogout'
import { useMe } from '@/hooks/auth/useMe'
import type { UserResponse } from '@/types/auth'
import { ROLE_LABEL, formatDate, requestStatusView } from './meView'
import { useBack } from './useBack'
import './me.css'

/** 마이페이지: 내 정보, 내 사서 권한 신청 상태, (사서) 승인 요청 메뉴, 로그아웃 */
export default function MyPage() {
  const back = useBack('/')
  const me = useMe()

  return (
    <Page title="내 정보" tone="gray" onBack={back} profile={false}>
      {me.data ? (
        <MyPageContent user={me.data} />
      ) : me.isError ? (
        <div className="me-state">
          <p>내 정보를 불러오지 못했습니다</p>
          <button type="button" className="me-retry" disabled={me.isFetching} onClick={() => void me.refetch()}>
            {me.isFetching ? '불러오는 중…' : '다시 시도'}
          </button>
          <LogoutButton />
        </div>
      ) : (
        <p className="me-state">불러오는 중…</p>
      )}
    </Page>
  )
}

function MyPageContent({ user }: { user: UserResponse }) {
  const librarian = user.role === 'LIBRARIAN'
  const status = requestStatusView(user)

  return (
    <div className="me">
      <section className="me-profile" aria-label="프로필">
        <span className="me-avatar" aria-hidden="true">
          {user.name.slice(0, 1)}
        </span>
        <div className="me-profile-main">
          <p className="me-name">
            {user.name}
            <span className={`me-role me-role--${librarian ? 'librarian' : 'worker'}`}>{ROLE_LABEL[user.role]}</span>
          </p>
          <p className="me-email">{user.email}</p>
        </div>
      </section>

      {status && (
        <section className={`me-status me-status--${status.tone}`} aria-label="사서 권한 신청 상태">
          <p className="me-status-title">{status.title}</p>
          <p className="me-status-desc">{status.desc}</p>
        </section>
      )}

      <dl className="me-card me-info">
        <div>
          <dt>담당 자료실</dt>
          <dd>{user.zone ?? '지정 안 함'}</dd>
        </div>
        <div>
          <dt>가입일</dt>
          <dd>{formatDate(user.createdAt) ?? '—'}</dd>
        </div>
      </dl>

      {librarian && <LibrarianRequestsMenu />}

      <LogoutButton />
    </div>
  )
}

function LibrarianRequestsMenu() {
  const requests = useLibrarianRequests(true)
  const count = requests.data?.length

  return (
    <Link to="/me/librarian-requests" className="me-card me-menu">
      <span className="me-menu-label">사서 승인 요청</span>
      {count !== undefined && (
        <span className={count > 0 ? 'me-count me-count--active' : 'me-count'}>{count > 0 ? `${count}건 대기` : '대기 없음'}</span>
      )}
      <ChevronRightIcon size={18} />
    </Link>
  )
}

function LogoutButton() {
  const { logout, pending } = useLogout()
  return (
    <button type="button" className="me-logout" disabled={pending} onClick={() => void logout()}>
      {pending ? '로그아웃 중…' : '로그아웃'}
    </button>
  )
}
