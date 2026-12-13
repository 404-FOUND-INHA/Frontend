import { useEffect, useState } from 'react'
import { Maximize, Minimize } from 'lucide-react'
import { apiMode } from '@/config/env'

// Browser fullscreen belongs to the document so it survives SPA route changes.
export default function MonitorTools() {
  const [expanded, setExpanded] = useState(Boolean(document.fullscreenElement))
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const sync = () => {
      setExpanded(Boolean(document.fullscreenElement))
      setFailed(false)
    }
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  const toggle = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      setFailed(true)
    }
  }
  const Icon = expanded ? Minimize : Maximize
  const label = expanded ? '전체 화면 종료' : '전체 화면'
  return (
    <div className="monitor-tools">
      {apiMode() === 'mock'
        ? <span className="monitor-mode">샘플 데이터</span>
        : import.meta.env.MODE === 'live' && <span className="monitor-mode monitor-live">운영 데이터</span>}
      {document.fullscreenEnabled && (
        <button type="button" title={label} aria-label={label} aria-pressed={expanded} onClick={toggle}>
          <Icon size={18} aria-hidden /><span>{label}</span>
        </button>
      )}
      {failed && <span role="alert">브라우저 메뉴에서 전체 화면을 켜 주세요.</span>}
    </div>
  )
}
