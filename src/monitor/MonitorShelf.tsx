import { motion } from 'motion/react'
import { ArrowLeft, ArrowRight, ArrowUpRight, ArrowRightLeft, Maximize, Scan, Undo2 } from 'lucide-react'
import { suggestedPosition } from '@/pages/shelf/detail/shelfBookOrder'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { ExpectedPosition } from '@/pages/shelf/detail/missingPosition'
import type { ShelfBook } from '@/pages/shelf/detail/shelfDetailModel'
import { bookStatusLabel } from '@/pages/shelf/detail/shelfDetailText'
import type { BrowseTarget } from '@/pages/shelf/detail/shelfLayout'
import { useShelfCapture } from '@/hooks/scan/useShelfCapture'
import ShelfPhoto from './ShelfPhoto'

interface Props {
  sessionId: number
  shelfId: number
  books: ShelfBook[]
  expected: ExpectedPosition[]
  order: BrowseTarget[]
  current?: BrowseTarget
  onChoose: (target: BrowseTarget) => void
  onClear: () => void
  children: ReactNode
}

function describeBook(book: ShelfBook) {
  const { observation, status, disposalState, disposalCandidate } = book
  const identified = status === 'NORMAL' || status === 'MISPLACED' || book.actionUnknown
  const disposal = disposalState === 'selected' ? '폐기 대상' :
    disposalCandidate && disposalState !== 'kept' ? '폐기 검토' : null
  const state = bookStatusLabel(book)
  return {
    title: (identified ? book.book?.title : observation.detectedTitle) || '제목 확인 필요',
    code: (identified ? book.book?.callNumber : observation.detectedLabelRaw) || '',
    tone: book.appearance.fill,
    label: disposal && status !== 'NORMAL' ? state + ' · ' + disposal : disposal ?? state,
  }
}

/** Both views use the viewer's ordered targets. A missing candidate is an estimate, never an observation. */
export default function MonitorShelf({ sessionId, shelfId, books, expected, order, current, onChoose, onClear, children }: Props) {
  const [showFront, setShowFront] = useState(false)
  const [fullPhoto, setFullPhoto] = useState(false)
  const [previewId, setPreviewId] = useState<number | null>(null)
  const strip = useRef<HTMLDivElement>(null)
  const observed = new Map(books.map((book, index) => [
    book.observationId, { ...describeBook(book), number: index + 1 },
  ]))
  const estimates = new Map(expected.map(({ candidate }) => [candidate.candidateId, {
    title: candidate.book.title, code: candidate.book.callNumber, tone: 'missing', label: '소재불명 · 추정 위치', number: '?',
  }]))
  const entries = order.flatMap(target => {
    const item = (target.kind === 'book' ? observed : estimates).get(target.id)
    return item ? [{ target, ...item }] : []
  })
  const hasBooks = entries.length > 0
  const front = hasBooks && showFront
  const preview = front ? '2D · 3D 보기' : '정면 보기'
  const position = current?.kind === 'book' && !expected.length ? suggestedPosition(books, shelfId, current.id) : null
  const [overflow, setOverflow] = useState(false)
  const selected = entries.findIndex(({ target }) => target.kind === current?.kind && target.id === current.id)

  // Preview only the front view. The observation order, review state and viewer stay untouched.
  const canPreview = front && selected >= 0 && position !== null
  const moving = canPreview && previewId === current?.id
  const { capture, loading, failed, retry } = useShelfCapture(sessionId, shelfId, front && books.length > 0)
  const photo = !moving && capture?.spines.some(region => observed.has(region.observationId)) ? capture : null
  const showStrip = !photo && !loading
  if (previewId !== null && !moving) setPreviewId(null)
  const displayed = [...entries]
  if (moving) {
    const [book] = displayed.splice(selected, 1)
    displayed.splice(position - 1, 0, book)
  }
  const activeIndex = moving ? position - 1 : selected

  useEffect(() => {
    const panel = strip.current
    if (!panel) return
    const observer = new ResizeObserver(() => setOverflow(panel.scrollWidth > panel.clientWidth + 2))
    observer.observe(panel)
    if (panel.firstElementChild) observer.observe(panel.firstElementChild)
    return () => observer.disconnect()
  }, [entries.length, showStrip])

  function scroll(direction: number) {
    const panel = strip.current
    if (panel) panel.scrollBy({ left: direction * panel.clientWidth * .8 })
  }

  useEffect(() => {
    if (activeIndex < 0) return
    const panel = strip.current
    const button = panel?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!button || !panel) return
    // Use layout coordinates even while Motion translates the book to its new position.
    const left = button.offsetLeft + (button.parentElement?.offsetLeft ?? 0)
    if (left < panel.scrollLeft || left + button.offsetWidth > panel.scrollLeft + panel.clientWidth) {
      panel.scrollLeft = left + (button.offsetWidth - panel.clientWidth) / 2
    }
  }, [activeIndex, front, showStrip])
  return (
    <>
      <div className="shelf-views" data-photo={front && !!photo}>
        {/* Keep the viewer mounted even while the book list is loading. */}
        <div className="shelf-view" inert={front}>{children}</div>
        {hasBooks && (
          <>
            <div className="shelf-view" inert={!front}>
              {photo && <ShelfPhoto key={photo.url} capture={photo} full={fullPhoto} observed={observed} current={current}
                onChoose={onChoose} onClear={onClear} />}
              {!photo && loading && <div className="capture-loading" role="status">촬영 사진 불러오는 중…</div>}
              {showStrip && <motion.div layoutScroll className="book-strip" ref={strip} role="group"
                aria-label={moving ? '이동 후 예상 순서' : '서가 배치 순서'}>
                <div className="spines">
                  {displayed.map(({ target, title, code, label, tone, number }, index) => (
                    <motion.button key={target.kind + target.id} type="button" className="spine" data-tone={tone}
                      data-variant={target.id % 5} data-preview={moving && index === activeIndex}
                      layout="position" layoutDependency={index} transition={{ layout: { duration: .4, ease: [.22, .72, .22, 1] } }}
                      title={[title, code, label].filter(Boolean).join(' · ')} aria-label={title + ', ' + label}
                      aria-pressed={index === activeIndex} onClick={() => onChoose(target)}>
                      {tone !== 'plain' && <span className="spine-flag">{moving && index === activeIndex ? '예상 위치' : label}</span>}
                      <span className="spine-name" data-long={title.length > 10}>{title}</span>
                      <span className="spine-tag">{moving ? index + 1 : number}</span>
                    </motion.button>
                  ))}
                </div>
              </motion.div>}
              {showStrip && failed && !moving && (
                <button type="button" className="capture-retry" onClick={() => void retry()}>촬영 사진 다시 불러오기</button>
              )}
            </div>
            <button
              type="button"
              className="shelf-preview"
              aria-label={preview + '로 전환'}
              title={preview + '로 전환'}
              onClick={() => setShowFront(value => !value)}
            >
              <span>
                {preview}
                <ArrowUpRight size={14} aria-hidden />
              </span>
            </button>
          </>
        )}
        {front && (
          <div className="shelf-move">
            {canPreview && !loading && (
              <>
                <span role="status">{moving ? '이동 후 예상 순서' : '청구기호 기준'}
                  <strong>{selected + 1}번째 → {position}번째</strong>
                </span>
                <button type="button" className="move-toggle" onClick={() => setPreviewId(moving ? null : entries[selected].target.id)}>
                  {moving ? <Undo2 size={16} aria-hidden /> : <ArrowRightLeft size={16} aria-hidden />}
                  {moving ? (capture ? '사진으로 돌아가기' : '원래 순서로') : '이동 미리보기'}
                </button>
              </>
            )}
            {photo && (
              <button type="button" className="capture-fit" onClick={() => setFullPhoto(value => !value)}>
                {fullPhoto ? <Scan size={16} aria-hidden /> : <Maximize size={16} aria-hidden />}
                {fullPhoto ? '책등 확대' : '전체 사진'}
              </button>
            )}
            {showStrip && overflow && (
              <>
                <button type="button" aria-label="왼쪽 도서 보기" onClick={() => scroll(-1)}><ArrowLeft size={17} /></button>
                <button type="button" aria-label="오른쪽 도서 보기" onClick={() => scroll(1)}><ArrowRight size={17} /></button>
              </>
            )}
          </div>
        )}
      </div>
      {hasBooks && (
        <aside className="position-list" aria-label="배치 도서">
          <h3>서가 도서 <span>{books.length}권</span></h3>
          <ol>
            {entries.map(({ target, title, code, label, tone, number }) => (
              <li key={target.kind + target.id}>
                <button type="button" data-tone={tone} onClick={() => onChoose(target)}>
                  <span>{number}</span>
                  <span className="position-title"><strong>{title}</strong>{code && <small>{code}</small>}</span>
                  <b>{label}</b>
                </button>
              </li>
            ))}
          </ol>
        </aside>
      )}
    </>
  )
}
