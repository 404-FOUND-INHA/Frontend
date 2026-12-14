import { Check } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { ShelfCapture } from '@/api/shelfCapture'
import type { BrowseTarget } from '@/pages/shelf/detail/shelfLayout'
import { captureFrame, outlinePoints, placeExpectedSpines, placeLabels, type PlacedSpine } from './captureLayout'

interface Props {
  capture: ShelfCapture & { url: string }
  arrangement: PlacedSpine[] | null
  preview: boolean
  full: boolean
  observed: ReadonlyMap<number, { title: string; label: string; tone: string }>
  order: readonly BrowseTarget[]
  estimates: ReadonlyMap<number, { title: string; label: string }>
  current?: BrowseTarget
  onChoose: (target: BrowseTarget) => void
  onClear: () => void
}

export default function ShelfPhoto({ capture, arrangement, preview, full, observed, order, estimates, current, onChoose, onClear }: Props) {
  const maskId = useId()
  const [width, setWidth] = useState(0)
  const photo = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(photo.current!)
    return () => observer.disconnect()
  }, [])
  const frame = captureFrame(capture, full)
  const ratio = frame.width / frame.height
  const base = arrangement ?? capture.spines.map(source => ({ source, bbox: source.bbox }))
  const { pieces, expected } = placeExpectedSpines(base, order, full ? captureFrame(capture, false) : frame,
    width > 0 ? frame.width / width : 0)
  const composite = !!arrangement || pieces !== base
  const spines = pieces.flatMap(({ source: { observationId }, bbox }) => {
    const book = observed.get(observationId)
    return book ? [{ region: { observationId, bbox }, label: book.label }] : []
  })
  const labels = placeLabels(spines, frame, width, expected)
  const x = (value: number) => (value - frame.x) / frame.width * 100 + '%'
  const y = (value: number) => (value - frame.y) / frame.height * 100 + '%'
  const regionStyle = ({ left, top, right, bottom }: PlacedSpine['bbox']) => ({
    left: x(left), top: y(top), width: (right - left) / frame.width * 100 + '%', height: (bottom - top) / frame.height * 100 + '%',
  })
  return (
    <div className="capture-stage" role="group" data-arranged={composite} data-estimated={expected.length > 0}
      aria-label={preview ? '이동 후 예상 배치' : expected.length ? '소재불명 예상 위치가 표시된 서가 사진' :
        arrangement ? '촬영한 책등의 조치 후 배치' : '서가 촬영 사진'}
      onKeyDown={event => { if (event.key === 'Escape') onClear() }}>
      <div className="capture-photo" ref={photo} style={{ aspectRatio: ratio, width: 'min(100cqw, ' + ratio * 100 + 'cqh)' }}>
        {/* 재배치할 때만 배경 전체를 흐린다. 위에 겹치는 책등과 상태 표지는 선명하게 유지한다. */}
        {composite ? (
          <svg aria-hidden className="capture-backdrop" viewBox={[frame.x, frame.y, frame.width, frame.height].join(' ')}
            preserveAspectRatio="none">
            <defs>
              <filter id={maskId + '-blur'} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
                <feGaussianBlur stdDeviation={Math.min(capture.width, capture.height) * .02} edgeMode="duplicate" />
                {/* 사진 경계에서 투명해진 픽셀로 뒤쪽의 짙은 배경이 비치지 않게 한다. */}
                <feComponentTransfer><feFuncA type="linear" slope="0" intercept="1" /></feComponentTransfer>
              </filter>
            </defs>
            <image href={capture.url} width={capture.width} height={capture.height} preserveAspectRatio="none"
              filter={'url(#' + maskId + '-blur)'} />
          </svg>
        ) : (
          <img src={capture.url} alt="점검 당시 서가 정면" draggable={false}
            style={{ left: x(0), top: y(0), width: capture.width / frame.width * 100 + '%', height: capture.height / frame.height * 100 + '%' }} />
        )}
        {pieces.map(({ source, bbox: placed }) => {
          const { observationId: id, bbox } = source
          const book = observed.get(id)
          if (!book && !composite) return null
          const { left, top } = placed
          const style = regionStyle(placed)
          const points = outlinePoints(source)
          const clip = maskId + '-' + id
          // 같은 원본 좌표계에서 사진 조각과 선택 윤곽을 함께 이동한다.
          const face = (
            <svg aria-hidden viewBox={[bbox.left, bbox.top, bbox.right - bbox.left, bbox.bottom - bbox.top].join(' ')} preserveAspectRatio="none">
              {composite && <>
                <clipPath id={clip}><path d={'M' + points + 'Z'} /></clipPath>
                <image href={capture.url} width={capture.width} height={capture.height}
                  preserveAspectRatio="none" clipPath={'url(#' + clip + ')'} />
              </>}
              {book && <polygon points={points} vectorEffect="non-scaling-stroke" />}
            </svg>
          )
          if (!book) return <div key={id} className="capture-spine" aria-hidden style={style}>{face}</div>
          const { title, label, tone } = book
          const selected = current?.kind === 'book' && current.id === id
          const tag = labels.get(id)
          return (
            <button type="button" key={id} className="capture-spine" data-tone={tone} data-observation-id={id}
              aria-pressed={selected} aria-label={title + ', ' + label} title={title + ' · ' + label}
              onClick={() => selected ? onClear() : onChoose({ kind: 'book', id })}
              style={style}>
              {face}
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
        {expected.map(({ candidateId, bbox }) => {
          const book = estimates.get(candidateId)
          if (!book) return null
          const selected = current?.kind === 'expected' && current.id === candidateId
          return (
            <button type="button" key={'expected-' + candidateId} className="capture-expected"
              data-candidate-id={candidateId} aria-pressed={selected} style={regionStyle(bbox)}
              aria-label={book.title + ', ' + book.label} title={book.title + ' · ' + book.label}
              onClick={() => selected ? onClear() : onChoose({ kind: 'expected', id: candidateId })}>
              <span aria-hidden>소재불명</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
