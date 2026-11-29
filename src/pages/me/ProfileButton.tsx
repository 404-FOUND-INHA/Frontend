import { Link } from 'react-router-dom'
import { UserIcon } from '@/components/common/icons'

/** 헤더 우측 아바타 버튼: 마이페이지로 간다. 생김새는 공통 헤더의 .pg-action을 그대로 쓴다. */
export default function ProfileButton() {
  return (
    <Link to="/me" className="pg-action" aria-label="내 정보">
      <UserIcon size={18} />
    </Link>
  )
}
