import { useEffect, useReducer, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { useLibraryPhotos } from '@/hooks/useLibraryPhotos'
import { initialSlides, nextSlide, updateSlides } from './seasonSlides'
import './loginSeasons.css'

const intervalMs = 6000
const preloadDelayMs = 1500
const motionQuery = '(prefers-reduced-motion: reduce)'

export default function LoginSeasons() {
  const { first, photos } = useLibraryPhotos()
  const [paused, setPaused] = useState(() => window.matchMedia(motionQuery).matches)

  useEffect(() => {
    const motion = window.matchMedia(motionQuery)
    const onChange = () => { if (motion.matches) setPaused(true) }
    motion.addEventListener('change', onChange)
    return () => motion.removeEventListener('change', onChange)
  }, [])

  return (
    <Slideshow key={photos[first].src} first={first} photos={photos} paused={paused}
      onToggle={() => setPaused(!paused)} />
  )
}

type SlideshowProps = ReturnType<typeof useLibraryPhotos> & { paused: boolean; onToggle: () => void }

function Slideshow({ first, photos, paused, onToggle }: SlideshowProps) {
  const [slides, dispatch] = useReducer(updateSlides, first, initialSlides)
  const { current, previous, pending, status } = slides
  const next = nextSlide(slides)
  const ready = status[current] === 'ready'

  useEffect(() => {
    if (paused || !ready || next === undefined || pending !== undefined) return
    const index = next
    let warmup: number
    let advance: number
    function clear() {
      window.clearTimeout(warmup)
      window.clearTimeout(advance)
    }
    function schedule() {
      clear()
      if (document.hidden) return
      warmup = window.setTimeout(() => dispatch({ type: 'preload', index }), preloadDelayMs)
      advance = window.setTimeout(() => dispatch({ type: 'select', index }), intervalMs)
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    return () => {
      clear()
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [current, next, paused, ready, pending])

  const Icon = paused ? Play : Pause
  return (
    <div className="login-seasons" role="group" aria-label="도서관 사계절 배경">
      <img className="login-season-preview" src={photos[first].preview} alt="" />
      {photos.map(({ src }, i) => status[i] && status[i] !== 'failed' && (
        <img key={src} src={src} alt="" decoding="async"
          fetchPriority={i === current || i === pending ? 'high' : 'low'}
          onLoad={event => {
            void event.currentTarget.decode().then(
              () => dispatch({ type: 'ready', index: i }),
              () => dispatch({ type: 'failed', index: i }),
            )
          }}
          onError={() => dispatch({ type: 'failed', index: i })}
          data-active={i === current && ready} data-previous={i === previous && status[i] === 'ready'} />
      ))}
      {next !== undefined && (
        <div className="login-season-controls">
          {photos.map(({ name }, i) => status[i] !== 'failed' && (
            <button key={name} type="button" aria-label={name + ' 배경 보기'}
              aria-pressed={i === current} aria-busy={i === pending}
              onClick={() => dispatch({ type: 'select', index: i })} />
          ))}
          <button type="button" aria-label={paused ? '배경 자동 전환 재생' : '배경 자동 전환 일시정지'}
            onClick={() => { dispatch({ type: 'cancel' }); onToggle() }}>
            <Icon size={15} fill="currentColor" aria-hidden />
          </button>
        </div>
      )}
    </div>
  )
}
