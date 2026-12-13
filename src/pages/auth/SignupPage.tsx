import { ArrowLeft } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { getSignupZones, signup } from '@/api/auth'
import { signupErrorText } from './authErrors'
import './auth.css'

type Role = 'librarian' | 'student'
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
// Backend 제한: 8~64자
const PW_RE = /^(?=.*[A-Za-z])(?=.*\d).{8,64}$/

/** 가입 완료 화면에 넘기는 상태. 사서를 신청했으면 승인 대기 안내를 보여 준다. */
export interface SignupCompleteState {
  librarianPending: boolean
}

export default function SignupPage() {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [role, setRole] = useState<Role>('librarian')
  const [room, setRoom] = useState('')
  const [agree, setAgree] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [pending, setPending] = useState(false)
  const [serverError, setServerError] = useState<{ field?: 'email' | 'room'; text: string } | null>(null)
  // 입력을 고치면 그 입력에 대한 이전 서버 오류는 더 맞지 않으므로 지운다.
  const clearServerError = (field: 'email' | 'room') => setServerError((prev) => (prev?.field === field ? null : prev))
  const zones = useQuery({ queryKey: ['auth', 'signupZones'], queryFn: getSignupZones, staleTime: Infinity })

  const errors = {
    name: name.trim() ? '' : '이름을 입력해주세요.',
    email: EMAIL_RE.test(email) ? '' : '올바른 이메일 형식이 아니에요.',
    pw: PW_RE.test(pw) ? '' : '영문, 숫자 포함 8~64자로 입력해주세요.',
    pw2: pw2 && pw === pw2 ? '' : '비밀번호가 일치하지 않아요.',
    agree: agree ? '' : '약관에 동의해주세요.',
  }
  const show = (k: keyof typeof errors) => (submitted && errors[k] ? errors[k] : '')

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (pending) return
    setSubmitted(true)
    setServerError(null)
    if (Object.values(errors).some(Boolean)) return
    setPending(true)
    try {
      const user = await signup({
        name: name.trim(),
        email: email.trim(),
        password: pw,
        requestedRole: role === 'librarian' ? 'LIBRARIAN' : 'STUDENT_WORKER',
        zone: room || undefined,
      })
      const state: SignupCompleteState = { librarianPending: user.librarianRequestStatus === 'PENDING' }
      navigate('/signup/complete', { replace: true, state })
    } catch (err) {
      setServerError(signupErrorText(err))
      setPending(false)
    }
  }

  const field = (k: keyof typeof errors, label: string, input: React.ReactNode) => (
    <div className="au-field">
      <label className="au-label" htmlFor={k}>{label}<em>*</em></label>
      {input}
      {show(k) && <p className="au-err">{show(k)}</p>}
      {!show(k) && serverError?.field === k && <p className="au-err" role="alert">{serverError.text}</p>}
    </div>
  )

  return (
    <div className="au">
      <header className="au-head">
        <button type="button" aria-label="뒤로가기" onClick={() => navigate(-1)}><ArrowLeft size={22} aria-hidden /></button>
        <h1>회원가입</h1>
      </header>
      <form className="au-form" onSubmit={(e) => void onSubmit(e)} noValidate>
        {field('name', '이름', <input id="name" className={'au-input' + (show('name') ? ' err' : '')} autoComplete="name" placeholder="이름을 입력하세요" value={name} onChange={(e) => setName(e.target.value)} />)}
        {field('email', '이메일', <input id="email" type="email" className={'au-input' + (show('email') ? ' err' : '')} autoComplete="email" placeholder="예: librarian@library.ac.kr" value={email} onChange={(e) => { setEmail(e.target.value); clearServerError('email') }} />)}
        {field('pw', '비밀번호', <input id="pw" type="password" className={'au-input' + (show('pw') ? ' err' : '')} autoComplete="new-password" placeholder="영문, 숫자 포함 8자 이상" value={pw} onChange={(e) => setPw(e.target.value)} />)}
        {field('pw2', '비밀번호 확인', <input id="pw2" type="password" className={'au-input' + (show('pw2') ? ' err' : '')} autoComplete="new-password" placeholder="비밀번호를 한 번 더 입력하세요" value={pw2} onChange={(e) => setPw2(e.target.value)} />)}

        <div className="au-field">
          <span className="au-label">역할<em>*</em></span>
          <div className="au-seg">
            <button type="button" className={role === 'librarian' ? 'on' : ''} aria-pressed={role === 'librarian'} onClick={() => setRole('librarian')}>사서</button>
            <button type="button" className={role === 'student' ? 'on' : ''} aria-pressed={role === 'student'} onClick={() => setRole('student')}>근로 학생</button>
          </div>
        </div>

        <div className="au-field">
          <label className="au-label" htmlFor="room">담당 자료실<small>(선택)</small></label>
          <div className="au-select">
            <select id="room" className="au-input" value={room} disabled={!zones.data} onChange={(e) => { setRoom(e.target.value); clearServerError('room') }}>
              <option value="">{zones.isPending ? '자료실을 불러오는 중…' : zones.isError ? '자료실을 불러오지 못했어요' : '자료실을 선택하세요'}</option>
              {zones.data?.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
          {zones.isError && (
            <p className="au-err">
              담당 자료실은 선택하지 않아도 가입할 수 있어요.{' '}
              <button type="button" className="au-retry" onClick={() => void zones.refetch()}>다시 불러오기</button>
            </p>
          )}
          {serverError?.field === 'room' && <p className="au-err" role="alert">{serverError.text}</p>}
          {role === 'librarian' && <p className="au-hint">사서 권한은 기존 사서가 승인하면 적용돼요. 승인 전에는 근로 학생 권한으로 이용할 수 있어요.</p>}
        </div>

        <label className="au-check" style={{ marginTop: 4 }}>
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>서비스 이용약관 및 개인정보 처리방침 동의 <b>(필수)</b></span>
        </label>
        {show('agree') && <p className="au-err">{show('agree')}</p>}

        <div className="au-spacer" />
        {serverError && !serverError.field && <p className="au-err" role="alert" style={{ marginBottom: 12 }}>{serverError.text}</p>}
        <button className="au-btn" type="submit" disabled={pending} aria-busy={pending}>{pending ? '가입 중…' : '가입하기'}</button>
      </form>
    </div>
  )
}
