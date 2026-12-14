import { seasons } from '@/assets/seasons'

type Status = 'loading' | 'ready' | 'failed'
type Slides = {
  current: number
  previous?: number
  pending?: number
  status: Partial<Record<number, Status>>
}

type Action =
  | { type: 'preload' | 'select' | 'ready' | 'failed'; index: number }
  | { type: 'cancel' }

export function initialSlides(first: number): Slides {
  return { current: first, status: { [first]: 'loading' } }
}

export function nextSlide({ current, status }: Slides) {
  for (let offset = 1; offset < seasons.length; offset++) {
    const index = (current + offset) % seasons.length
    if (status[index] !== 'failed') return index
  }
}

function show(slides: Slides, index: number): Slides {
  return { status: slides.status, current: index, previous: slides.current }
}

export function updateSlides(slides: Slides, action: Action): Slides {
  if (action.type === 'cancel') return { ...slides, pending: undefined }
  const { index, type } = action
  const { current, status, pending } = slides
  if (status[index] === 'failed') return slides
  switch (type) {
    case 'preload':
      if (status[index]) return slides
      return { ...slides, status: { ...status, [index]: 'loading' } }
    case 'select':
      if (index === current) return { ...slides, pending: undefined }
      if (status[index] === 'ready') return show(slides, index)
      return { ...slides, pending: index, status: { ...status, [index]: 'loading' } }
    case 'ready': {
      const loaded: Slides = { ...slides, status: { ...status, [index]: 'ready' } }
      // 먼저 누른 계절이 늦게 도착해도 마지막으로 선택한 계절만 표시한다.
      return pending === index ? show(loaded, index) : loaded
    }
    case 'failed': {
      const failed: Slides = {
        ...slides,
        status: { ...status, [index]: 'failed' },
        pending: pending === index ? undefined : pending,
      }
      if (index !== current) return failed
      const fallback = pending ?? nextSlide(failed)
      if (fallback === undefined) return failed
      return { current: fallback, status: { ...failed.status, [fallback]: status[fallback] ?? 'loading' } }
    }
  }
}
