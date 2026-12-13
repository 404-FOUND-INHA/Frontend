import { Check } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import type { ShelfCapture } from '@/api/shelfCapture'
import type { BrowseTarget } from '@/pages/shelf/detail/shelfLayout'
import { captureFrame, outlinePoints, placeLabels } from './captureLayout'

interface Props {
  capture: ShelfCapture & { url: string }
  full: boolean
  observed: ReadonlyMap<number, { title: string; label: string; tone: string }>
  current?: BrowseTarget
  onChoose: (target: BrowseTarget) => void
  onClear: () => void
}

export default function ShelfPhoto({ capture, full, observed, current, onChoose, onClear }: Props) {
  const [width, setWidth] = useState(0)
  const photo = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(photo.current!)
    return () => observer.disconnect()
  }, [])
  const frame = captureFrame(capture, full)
  const ratio = frame.width / frame.height
  // 사서의 조치로 목록 순서가 바뀌어도 사진의 책등 위치는 변하지 않는다.
  const spines = capture.spines.flatMap(region => {
    const book = observed.get(region.observationId)
    return book ? [{ region, ...book }] : []
  })
  const labels = placeLabels(spines, frame, width)
  const x = (value: number) => (value - frame.x) / frame.width * 100 + '%'
  const y = (value: number) => (value - frame.y) / frame.height * 100 + '%'
  return (
    <div className="capture-stage" role="group" aria-label="서가 촬영 사진"
      onKeyDown={event => { if (event.key === 'Escape') onClear() }}>
      <div className="capture-photo" ref={photo} style={{ aspectRatio: ratio, width: 'min(100cqw, ' + ratio * 100 + 'cqh)' }}>
        <img src={capture.url} alt="점검 당시 서가 정면" draggable={false}
          style={{ left: x(0), top: y(0), width: capture.width / frame.width * 100 + '%', height: capture.height / frame.height * 100 + '%' }} />
        {spines.map(({ region, title, label, tone }) => {
          const { observationId: id, bbox: { left, top, right, bottom } } = region
          const selected = current?.kind === 'book' && current.id === id
          const tag = labels.get(id)
          return (
            <button type="button" key={id} className="capture-spine" data-tone={tone} data-observation-id={id}
              aria-pressed={selected} aria-label={title + ', ' + label} title={title + ' · ' + label}
              onClick={() => selected ? onClear() : onChoose({ kind: 'book', id })}
              style={{ left: x(left), top: y(top), width: (right - left) / frame.width * 100 + '%', height: (bottom - top) / frame.height * 100 + '%' }}>
              <svg aria-hidden viewBox={[left, top, right - left, bottom - top].join(' ')} preserveAspectRatio="none">
                <polygon points={outlinePoints(region)} vectorEffect="non-scaling-stroke" />
              </svg>
              {tag && (
                <span className="capture-status" aria-hidden style={{
                  ...tag, left: tag.left - (left - frame.x) * width / frame.width, top: tag.top - (top - frame.y) * width / frame.width,
                }}>
                  {label === '정상' ? <Check size={15} strokeWidth={3} /> :
                    label.split(' · ').map(line => <span key={line}>{line}</span>)}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
