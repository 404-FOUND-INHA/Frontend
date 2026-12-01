import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { apiMode } from '@/config/env'
import { meQueryOptions } from '@/hooks/auth/useMe'
import { scanMeQueryOptions, useAuthSessionKey } from '@/hooks/scan/authSession'
import { avatarInitial } from './avatar'
import { UserIcon } from './icons'

/**
 * 헤더 우측 아바타: 로그인한 사용자 이름의 첫 글자를 보여 주고 마이페이지로 간다.
 * 사용자 정보는 지금 저장된 토큰의 세션에서 확인한 값만 쓰고, 모르면 기본 아이콘을 보여 준다.
 */
export default function ProfileButton() {
  const session = useAuthSessionKey()
  const http = apiMode() === 'http'
  // mock 모드는 토큰 없이 Mock 사서로 쓰므로 세션을 확인하지 않는다.
  const sessionMe = useQuery({ ...scanMeQueryOptions(session), enabled: http && session !== null })
  const mockMe = useQuery({ ...meQueryOptions(), enabled: !http })
  const name = (http ? sessionMe : mockMe).data?.name
  const initial = avatarInitial(name)
  return (
    <Link to="/me" className="pg-action pg-avatar" aria-label={name ? `내 정보 (${name})` : '내 정보'}>
      {initial ? <span aria-hidden="true">{initial}</span> : <UserIcon size={18} />}
    </Link>
  )
}
