import { markOnboardingDone } from '@/utils/onboarding'
import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { login } from '@/api/auth'
import { saveTokens } from '@/auth/tokenStore'
import { loginErrorText } from './authErrors'
import LoginSeasons from './LoginSeasons'
import logo from '@/assets/libsync-library-wordmark.svg'
import './auth.css'

export default function LoginPage() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [keep, setKeep] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const queryClient = useQueryClient()

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (pending) return
    if (!email.trim() || !password) {
      setError('이메일과 비밀번호를 입력해주세요.')
      return
    }
    setError('')
    setPending(true)
    try {
      const tokens = await login({ email: email.trim(), password })
      saveTokens(tokens, keep)
      markOnboardingDone()
      // 이전 사용자의 조회 결과가 남지 않도록 비운다.
      queryClient.clear()
      navigate('/', { replace: true })
    } catch (err) {
      setError(loginErrorText(err))
      setPending(false)
    }
  }

  return (
    <div className="au au-login">
      <div className="au-pad" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        <div className="au-brand">
          <img src={logo} width={190} alt="LibSync" />
          <p>CV 기반 스마트 장서점검 서비스</p>
        </div>

        <form onSubmit={(e) => void onSubmit(e)} noValidate>
          <div className="au-field">
            <label className="au-label" htmlFor="email">이메일</label>
            <input id="email" className="au-input" type="email" autoComplete="email" placeholder="이메일을 입력하세요" value={email} onChange={(e) => { setEmail(e.target.value); setError('') }} />
          </div>
          <div className="au-field">
            <label className="au-label" htmlFor="pw">비밀번호</label>
            <input id="pw" className="au-input" type="password" autoComplete="current-password" placeholder="비밀번호를 입력하세요" value={password} onChange={(e) => { setPassword(e.target.value); setError('') }} />
          </div>
          <label className="au-check" style={{ margin: '4px 0 24px' }}>
            <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
            로그인 상태 유지
          </label>
          {error && <p className="au-err" role="alert" style={{ margin: '-8px 0 12px' }}>{error}</p>}
          <button className="au-btn" type="submit" disabled={pending} aria-busy={pending}>{pending ? '로그인 중…' : '로그인'}</button>
          <div className="au-links">
            <button type="button">아이디 찾기</button>
            <i />
            <button type="button">비밀번호 재설정</button>
          </div>
        </form>

        <div className="au-bottom">
          아직 계정이 없으신가요?<Link to="/signup">회원가입</Link>
        </div>
      </div>
      <LoginSeasons />
    </div>
  )
}
