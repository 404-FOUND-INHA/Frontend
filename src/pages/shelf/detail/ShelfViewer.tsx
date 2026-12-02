import {
  Fragment,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import type { Size } from '../mapGeometry'
import { useMapGestures } from '../useMapGestures'
import type { ExpectedPosition } from './missingPosition'
import {
  MAX_SCENE_ZOOM,
  ZOOM_STEP,
  clampPan,
  fitView,
  fitZoom,
  homeView,
  isFitView,
  panView,
  revealScroll,
  revealShift,
  rotateView,
  shelfSize,
  zoomView,
  type Dimension,
  type SceneView,
  type Stage,
} from './sceneView'
import type { ShelfBook } from './shelfDetailModel'
import { bookAccessibleName, expectedAccessibleName } from './shelfDetailText'
import type { BookSlot, ObservedSlot, ShelfScene } from './shelfLayout'
import './shelfViewer.css'

/** 화면 크기를 재기 전에 쓰는 값 (390×844 기준) */
const INITIAL_SIZE: Size = { width: 390, height: 580 }
/** 원근감. 확대해도 모양이 같도록 배율을 곱하고, 아주 긴 서가는 서가 폭만큼 늘린다. */
const PERSPECTIVE = 1600
/** 고른 책을 보이게 할 때 좌우 가장자리에 두는 여백 */
const REVEAL_MARGIN = 12
/** 원근 때문에 한 번에 맞지 않을 수 있어 다시 재는 횟수 */
const REVEAL_ATTEMPTS = 4
const DIMENSIONS: readonly Dimension[] = ['2d', '3d']
/** 이보다 좁게 그린 책 위의 표시는 줄인다. */
const MARKER_SIZE = { min: 7, max: 12 }

type Mode = 'rotate' | 'move'

interface ShelfViewerProps {
  /** 서가 영역의 읽어 주는 이름 */
  label: string
  scene: ShelfScene
  /** 가운데 단의 관측 도서. scene의 가운데 단과 observationId로 이어진다. */
  books: readonly ShelfBook[]
  selectedId: number | null
  /** 책이나 빈 곳을 누르면 부른다. null은 선택 해제다. */
  onSelect: (observationId: number | null) => void
  /** 예상 위치를 표시할 소재불명 후보. scene의 가운데 단과 candidateId로 이어진다. */
  expected?: readonly ExpectedPosition[]
  selectedCandidateId?: number | null
  onSelectCandidate?: (candidateId: number) => void
  /**
   * 값이 바뀌면 고른 책이 보이게 옮긴다. 화면에서 책을 누르지 않고 고를 때(이전·다음, 상태 항목, 위치 보기) 바꾼다.
   * 같은 영역에서 data-shelf-cover를 붙인 요소는 서가 아래쪽을 가리는 것으로 본다.
   */
  revealRequest?: number
}

/**
 * CSS로 그린 3단 서가와 이동·확대 조작. 정면에서 보는 2D(처음)와 회전할 수 있는 3D를 전환한다.
 * 조회나 저장을 하지 않고 선택은 호출하는 쪽이 관리한다. 가운데 단의 관측 도서와 소재불명 예상 위치만 고를 수 있고
 * 위·아래 단은 장식이다.
 */
export default function ShelfViewer({
  label,
  scene,
  books,
  selectedId,
  onSelect,
  expected = [],
  selectedCandidateId = null,
  onSelectCandidate,
  revealRequest = 0,
}: ShelfViewerProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState(INITIAL_SIZE)
  const [dimension, setDimension] = useState<Dimension>('2d')
  /** 사용자가 바꾼 보기. null이면 처음 보기이며 화면 크기와 도서를 따라간다. */
  const [moved, setView] = useState<SceneView | null>(null)
  const [mode, setMode] = useState<Mode>('rotate')
  const { booksWidth } = scene
  const area: Stage = useMemo(() => ({ ...stage, booksWidth }), [stage, booksWidth])
  /** 화면 크기가 바뀌어 한계를 벗어난 위치는 지금의 한계 안으로 옮겨 보여 준다. */
  const view = useMemo(
    () => (moved ? clampPan(moved, area) : homeView(dimension, area)),
    [moved, dimension, area],
  )
  // 이어지는 조작은 보이는 위치에서 시작한다.
  const change = (next: (view: SceneView) => SceneView) =>
    setView((old) => next(old ? clampPan(old, area) : homeView(dimension, area)))
  const flat = dimension === '2d'
  /** 한 손가락 끌기가 하는 일. 2D에는 회전이 없다. */
  const dragMode: Mode = flat ? 'move' : mode

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element
      if (width > 0 && height > 0) {
        setStage((old) => (old.width === width && old.height === height ? old : { width, height }))
      }
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const gestures = useMapGestures(ref, {
    onPan: (dx, dy) => change((v) => (dragMode === 'rotate' ? rotateView(v, dx, dy) : panView(v, dx, dy, area))),
    onZoom: (point, factor, dx = 0, dy = 0) =>
      change((v) => {
        const center = { x: point.x - area.width / 2, y: point.y - area.height / 2 }
        return panView(zoomView(v, factor, area, center), dx, dy, area)
      }),
  })

  const geometry = geometryOf(scene, area, view.zoom)
  const minZoom = fitZoom(area)
  // 긴 서가에서 전체 보기가 아니면 전체 보기를, 그 밖에는 처음 보기를 권한다.
  const offersOverview = minZoom < 1 && !isFitView(view, area)
  const selector =
    selectedId !== null
      ? `[data-observation-id="${selectedId}"]`
      : selectedCandidateId !== null
        ? `[data-candidate-id="${selectedCandidateId}"]`
        : null

  const selectedIndex = selectedId === null ? -1 : books.findIndex((book) => book.observationId === selectedId)
  const previous = useRef({ revealRequest, selectedId, selectedIndex })
  const attempts = useRef(0)
  useLayoutEffect(() => {
    const last = previous.current
    previous.current = { revealRequest, selectedId, selectedIndex }
    // 조치한 책이 화면 밖으로 옮겨져도 선택한 채로 새 자리를 보여 준다.
    const bookMoved = last.selectedId === selectedId && last.selectedIndex !== selectedIndex
    if (last.revealRequest !== revealRequest || bookMoved) {
      attempts.current = REVEAL_ATTEMPTS
    }
    if (attempts.current === 0) return
    attempts.current -= 1
    const shift = ref.current && selector ? measureReveal(ref.current, selector) : null
    const next = shift && panView(view, shift.dx, shift.dy, area)
    if (next && (next.x !== view.x || next.y !== view.y)) setView(next)
    else attempts.current = 0
  }, [revealRequest, selectedId, selectedIndex, selector, view, area])

  const switchTo = (next: Dimension) => {
    if (next === dimension) return
    setDimension(next)
    setView(null)
    // 처음 위치에서 고른 책이 카드에 가려 확인하기 어려우면 보이게 옮긴다.
    attempts.current = REVEAL_ATTEMPTS
  }

  const bookById = new Map(books.map((book) => [book.observationId, book]))
  const candidateById = new Map(expected.map((position) => [position.candidate.candidateId, position]))

  return (
    <>
      <div
        ref={ref}
        className="s3d-surface"
        role="group"
        aria-label={label}
        data-dimension={dimension}
        data-mode={dragMode}
        data-view={`${view.yaw.toFixed(1)} ${view.pitch.toFixed(1)} ${view.zoom.toFixed(3)} ${view.x.toFixed(0)} ${view.y.toFixed(0)}`}
        style={
          flat
            ? undefined
            : { perspective: `${Math.max(PERSPECTIVE, shelfSize(area).width) * view.zoom}px` }
        }
        {...gestures.handlers}
        onClick={(event) => {
          if (gestures.consumeDrag()) return
          const target = (event.target as Element).closest('[data-observation-id], [data-candidate-id]')
          const candidate = target?.getAttribute('data-candidate-id')
          if (candidate) {
            if (Number(candidate) === selectedCandidateId) onSelect(null)
            else onSelectCandidate?.(Number(candidate))
            return
          }
          const value = target?.getAttribute('data-observation-id')
          const id = value ? Number(value) : null
          onSelect(id === selectedId ? null : id)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onSelect(null)
        }}
      >
        <div
          className="s3d-case"
          style={
            {
              width: geometry.width,
              height: geometry.height,
              transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px)${
                flat ? '' : ` rotateX(${-view.pitch}deg) rotateY(${view.yaw}deg)`
              }`,
              // 긴 서가가 크게 휘둘리지 않도록 서가의 중심이 아니라 화면 중앙을 축으로 좌우 회전한다.
              transformOrigin: flat ? undefined : `calc(50% - ${view.x}px) 50%`,
              '--marker': `${Math.max(MARKER_SIZE.min, MARKER_SIZE.max * Math.min(1, view.zoom))}px`,
            } as CSSProperties
          }
        >
          <Frame geometry={geometry} />
          {scene.tiers.map((tier, index) =>
            tier.kind === 'decoration' ? (
              <div key={index} className="s3d-tier" aria-hidden="true" data-tier="decoration">
                {tier.books.filter(geometry.fits).map((slot) => (
                  <div key={slot.left} className={`s3d-book s3d-book--tone${slot.tone}`} style={geometry.book(slot, index)}>
                    <span className="s3d-front" />
                    <Sides />
                  </div>
                ))}
              </div>
            ) : (
              <div key={index} className="s3d-tier" data-tier="observed">
                {tier.books.map((slot) => {
                  const book = bookById.get(slot.observationId)
                  if (!book) return null
                  return (
                    <ObservedBook
                      key={slot.observationId}
                      book={book}
                      slot={slot}
                      selected={slot.observationId === selectedId}
                      style={geometry.book(slot, index, slot.observationId === selectedId)}
                    />
                  )
                })}
                {tier.expected.map((slot) => {
                  const position = candidateById.get(slot.candidateId)
                  if (!position) return null
                  const selected = slot.candidateId === selectedCandidateId
                  return (
                    <div
                      key={`expected-${slot.candidateId}`}
                      className={`s3d-book s3d-book--expected${selected ? ' s3d-book--selected' : ''}`}
                      style={geometry.book(slot, index, selected)}
                      data-candidate-id={slot.candidateId}
                    >
                      <button
                        type="button"
                        className="s3d-front"
                        aria-pressed={selected}
                        aria-label={expectedAccessibleName(position)}
                      >
                        <span className="s3d-markers" aria-hidden="true">
                          <span className="s3d-marker shelf-swatch--missing" />
                        </span>
                      </button>
                    </div>
                  )
                })}
              </div>
            ),
          )}
        </div>
      </div>

      <div className="s3d-toolbar" role="group" aria-label="서가 보기 조작">
        {!flat && (
          <>
            <ToolButton label="이동" pressed={mode === 'move'} onClick={() => setMode('move')}>
              <path d="M12 3v18M3 12h18M12 3 9.5 5.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5" />
            </ToolButton>
            <ToolButton label="회전" pressed={mode === 'rotate'} onClick={() => setMode('rotate')}>
              <ellipse cx="12" cy="12" rx="9" ry="4.5" />
              <path d="M12 3a4.5 9 0 0 1 0 18M12 3a4.5 9 0 0 0 0 18" />
            </ToolButton>
            <span className="s3d-divider" aria-hidden="true" />
          </>
        )}
        <ToolButton
          label="축소"
          disabled={view.zoom <= minZoom + 1e-6}
          onClick={() => change((v) => zoomView(v, 1 / ZOOM_STEP, area))}
        >
          <path d="M5 12h14" />
        </ToolButton>
        <ToolButton
          label="확대"
          disabled={view.zoom >= MAX_SCENE_ZOOM - 1e-6}
          onClick={() => change((v) => zoomView(v, ZOOM_STEP, area))}
        >
          <path d="M12 5v14M5 12h14" />
        </ToolButton>
        <span className="s3d-divider" aria-hidden="true" />
        <ToolButton
          label={offersOverview ? '전체 보기' : '기본 보기'}
          onClick={() => setView(offersOverview ? fitView(dimension, area) : null)}
        >
          <path d={offersOverview ? 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5' : 'M5 12a7 7 0 1 0 2.2-5.1M5 4v4h4'} />
        </ToolButton>
        <span className="s3d-divider" aria-hidden="true" />
        <div className="s3d-dimension" role="group" aria-label="보기 방식">
          {DIMENSIONS.map((option) => (
            <button
              key={option}
              type="button"
              aria-label={`${option.toUpperCase()} 보기`}
              aria-pressed={option === dimension}
              onClick={() => switchTo(option)}
            >
              {option.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
    </>
  )
}

/**
 * 고른 책을 확인할 수 있게 서가를 옮길 화면 거리. 회전과 원근이 반영된 실제 위치로 잰다.
 * 아래의 카드에 일부가 가리는 것은 두고, 카드 위(책이 조작 버튼 아래에 있으면 그 아래)에 확인할 만큼 보이지 않을 때만 옮긴다.
 * 본문이 스크롤돼 서가의 일부만 화면에 있으면 보이는 부분을 기준으로 하고, 그 부분이 모자라면 본문을 먼저 스크롤한다.
 */
function measureReveal(surface: HTMLElement, selector: string) {
  const front = surface.querySelector(`${selector} .s3d-front`)
  if (!front) return null
  const container = surface.parentElement
  const scroller = surface.closest('.pg-scroll')
  /** 지금 위치의 책, 가리지 않는 서가 영역, 본문의 표시 영역 */
  const measure = () => {
    const book = front.getBoundingClientRect()
    const frame = surface.getBoundingClientRect()
    const toolbar = container?.querySelector('.s3d-toolbar')?.getBoundingClientRect()
    const cover = container?.querySelector('[data-shelf-cover]')?.getBoundingClientRect()
    const underToolbar = toolbar && book.right > toolbar.left && book.left < toolbar.right
    return {
      book,
      band: {
        left: frame.left,
        right: frame.right,
        top: underToolbar ? toolbar.bottom : frame.top,
        bottom: cover ? cover.top : frame.bottom,
      },
      view: scroller?.getBoundingClientRect() ?? { left: 0, right: innerWidth, top: 0, bottom: innerHeight },
    }
  }

  let { book, band, view } = measure()
  const distance = scroller ? revealScroll(book, band, view) : 0
  if (scroller && distance !== 0) {
    scroller.scrollTop -= distance
    ;({ book, band, view } = measure())
  }
  const area = {
    left: Math.max(band.left, view.left) + REVEAL_MARGIN,
    right: Math.min(band.right, view.right) - REVEAL_MARGIN,
    top: Math.max(band.top, view.top),
    bottom: Math.min(band.bottom, view.bottom),
  }
  // 보일 공간이 없으면 서가를 옮겨도 소용이 없다.
  return area.bottom > area.top ? revealShift(book, area) : null
}

function ObservedBook({
  book,
  slot,
  selected,
  style,
}: {
  book: ShelfBook
  slot: ObservedSlot
  selected: boolean
  style: CSSProperties
}) {
  const { fill, markers } = book.appearance
  const classes = [
    's3d-book',
    fill === 'plain' ? `s3d-book--tone${slot.tone}` : `s3d-book--${fill}`,
    selected && 's3d-book--selected',
  ]
  return (
    <div
      className={classes.filter(Boolean).join(' ')}
      style={style}
      data-observation-id={book.observationId}
      data-fill={fill}
      data-markers={markers.join(' ')}
    >
      <button type="button" className="s3d-front" aria-pressed={selected} aria-label={bookAccessibleName(book)}>
        {markers.length > 0 && (
          <span className={markers.length > 1 ? 's3d-markers s3d-markers--pair' : 's3d-markers'} aria-hidden="true">
            {markers.map((marker) => (
              <span key={marker} className={`s3d-marker shelf-swatch--${marker}`} />
            ))}
          </span>
        )}
      </button>
      <Sides />
    </div>
  )
}

/** 책의 윗면과 양옆. 앞면에서 뒤로 이어진다. */
function Sides() {
  return (
    <>
      <span className="s3d-top" aria-hidden="true" />
      <span className="s3d-left" aria-hidden="true" />
      <span className="s3d-right" aria-hidden="true" />
    </>
  )
}

type Geometry = ReturnType<typeof geometryOf>

/** 서가 안의 자리(px). 확대는 크기를 곱해 다시 그려 테두리가 흐려지거나 두꺼워지지 않게 한다. */
function geometryOf(scene: ShelfScene, stage: Stage, zoom: number) {
  const base = shelfSize(stage)
  const width = base.width * zoom
  const height = base.height * zoom
  const depth = base.depth * zoom
  const wall = base.wall * zoom
  const board = height * 0.034
  const tierHeight = (height - wall - board * scene.tiers.length) / scene.tiers.length
  /** 확대하지 않은 서가의 안쪽 폭 */
  const inner = base.width - base.wall * 2
  const floorOf = (tier: number) => wall + (tier + 1) * tierHeight + tier * board

  return {
    width,
    height,
    depth,
    wall,
    board,
    floors: scene.tiers.map((_, tier) => floorOf(tier)),
    /** 서가 안에 다 들어가는 자리인가. 장식은 서가보다 길게 만들어 둔다. */
    fits: (slot: BookSlot) => slot.left + slot.width <= inner,
    /** 고른 책은 앞으로 조금 빼내 테두리가 옆 책에 가리지 않게 한다. */
    book(slot: BookSlot, tier: number, pulled = false): CSSProperties {
      const bookHeight = tierHeight * slot.heightRatio * 0.94
      return {
        left: wall + slot.left * zoom,
        top: floorOf(tier) - bookHeight,
        width: slot.width * zoom,
        '--book-width': `${slot.width * zoom}px`,
        height: bookHeight,
        transform: `translateZ(${depth * (pulled ? 0.44 : 0.3)}px)`,
        '--book-depth': `${depth * 0.62}px`,
      } as CSSProperties
    },
  }
}

/** 뒤판, 옆판, 앞 테두리와 선반 */
function Frame({ geometry }: { geometry: Geometry }) {
  const { width, height, depth, wall, board, floors } = geometry
  const front = `translateZ(${depth / 2}px)`
  const backward = `${front} rotateY(90deg)`
  const flat = `${front} rotateX(-90deg)`
  return (
    <div className="s3d-frame" aria-hidden="true">
      <span className="s3d-back" style={{ inset: 0, transform: `translateZ(${-depth / 2}px)` }} />
      <span className="s3d-wall" style={{ left: 0, top: 0, width: depth, height, transform: backward }} />
      <span className="s3d-wall" style={{ left: width, top: 0, width: depth, height, transform: backward }} />
      <span className="s3d-cap" style={{ left: 0, top: 0, width, height: depth, transform: flat }} />
      <span className="s3d-edge s3d-edge--top" style={{ left: 0, top: 0, width, height: wall, transform: front }} />
      <span
        className="s3d-edge s3d-edge--left"
        style={{ left: 0, top: wall, width: wall, height: height - wall, transform: front }}
      />
      <span
        className="s3d-edge s3d-edge--right"
        style={{ left: width - wall, top: wall, width: wall, height: height - wall, transform: front }}
      />
      {floors.map((floor) => (
        <Fragment key={floor}>
          <span className="s3d-board-top" style={{ left: 0, top: floor, width, height: depth, transform: flat }} />
          <span
            className="s3d-board"
            style={{ left: -wall * 0.3, top: floor, width: width + wall * 0.6, height: board, transform: front }}
          />
        </Fragment>
      ))}
    </div>
  )
}

function ToolButton({
  label,
  pressed,
  disabled,
  onClick,
  children,
}: {
  label: string
  pressed?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button type="button" aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      <svg
        viewBox="0 0 24 24"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {children}
      </svg>
    </button>
  )
}
