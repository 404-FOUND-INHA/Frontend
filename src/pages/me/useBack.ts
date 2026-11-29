import { useLocation, useNavigate } from 'react-router-dom'

/** 뒤로 가기. 주소로 바로 들어와 앱 안의 이전 화면이 없으면 fallback으로 간다. */
export function useBack(fallback: string): () => void {
  const navigate = useNavigate()
  const location = useLocation()
  return () => {
    if (location.key === 'default') navigate(fallback, { replace: true })
    else navigate(-1)
  }
}
