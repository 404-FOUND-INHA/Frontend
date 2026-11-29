import { describe, expect, it } from 'vitest'
import {
  FLAT_VIEW,
  INITIAL_VIEW,
  MAX_PITCH,
  MAX_SCENE_ZOOM,
  YAW_LIMIT,
  caseSize,
  clampPan,
  cycleNext,
  fitView,
  fitZoom,
  homeView,
  initialViewOf,
  isFitView,
  neighborOf,
  panView,
  revealScroll,
  revealShift,
  rotateView,
  shelfSize,
  zoomView,
} from './sceneView'

const STAGE = { width: 390, height: 580 }

describe('서가의 크기', () => {
  it.each([
    [390, 580],
    [360, 340],
    [430, 700],
  ])('%i×%i 화면에 좌우 여백과 조작 버튼 자리를 두고 담긴다', (width, height) => {
    const size = caseSize({ width, height })
    expect(size.width).toBeLessThanOrEqual(width - 48)
    expect(size.height).toBeLessThanOrEqual(height - 112 + 1e-6)
    expect(size.width).toBeGreaterThanOrEqual(160)
  })
})

describe('2D와 3D의 처음 상태', () => {
  it('2D는 정면에서, 3D는 비스듬하게 시작하고 위치와 배율은 같다', () => {
    expect(initialViewOf('2d')).toEqual({ yaw: 0, pitch: 0, zoom: 1, x: 0, y: 0 })
    expect(initialViewOf('3d')).toEqual(INITIAL_VIEW)
  })

  it('2D에서 옮기고 확대해도 각도는 정면 그대로다', () => {
    const view = panView(zoomView(FLAT_VIEW, 2, STAGE, { x: 40, y: 30 }), 50, -60, STAGE)
    expect(view).toMatchObject({ yaw: 0, pitch: 0, zoom: 2 })
  })
})

describe('긴 서가의 처음 보기와 전체 보기', () => {
  const long = { ...STAGE, booksWidth: 1260 }
  const { width } = shelfSize(long)
  /** 화면에서 본 서가의 왼쪽과 오른쪽 끝 */
  const edges = ({ x, zoom }: { x: number; zoom: number }) => [
    STAGE.width / 2 + x - (width * zoom) / 2,
    STAGE.width / 2 + x + (width * zoom) / 2,
  ]

  it('책이 많으면 높이는 그대로 두고 가로로만 늘어난다', () => {
    expect(width).toBeCloseTo(1260 + caseSize(STAGE).width * 0.07)
    expect(shelfSize(long).height).toBe(caseSize(STAGE).height)
    expect(shelfSize({ ...STAGE, booksWidth: 100 }).width).toBe(caseSize(STAGE).width)
  })

  it('처음에는 기본 배율에서 서가의 왼쪽 끝이 보인다', () => {
    for (const dimension of ['2d', '3d'] as const) {
      const home = homeView(dimension, long)
      expect(home).toMatchObject({ zoom: 1, y: 0, yaw: initialViewOf(dimension).yaw })
      expect(edges(home)[0]).toBeCloseTo(24)
    }
  })

  it('전체 보기는 서가의 양끝이 여백 안에 들어온다', () => {
    const fit = fitView('2d', long)
    expect(fit.zoom).toBeCloseTo((STAGE.width - 48) / width)
    expect(edges(fit)[0]).toBeCloseTo(24)
    expect(edges(fit)[1]).toBeCloseTo(STAGE.width - 24)
    expect([isFitView(fit, long), isFitView(homeView('2d', long), long)]).toEqual([true, false])
    expect(isFitView({ ...fit, yaw: 20 }, long)).toBe(true)
  })

  it('끝까지 줄이면 어느 위치에서 시작해도 전체 보기가 되고 기본 배율보다 크게도 확대한다', () => {
    const start = panView(homeView('2d', long), -9_999, 0, long)
    let view = start
    for (let i = 0; i < 10; i++) view = zoomView(view, 1 / 1.4, long)
    expect(view.zoom).toBeCloseTo(fitZoom(long))
    expect(view.x).toBeCloseTo(0)
    for (let i = 0; i < 20; i++) view = zoomView(view, 1.4, long)
    expect(view.zoom).toBe(MAX_SCENE_ZOOM)
  })

  it.each([1, 0.7, 0.4, 0.28, 2, 5])('배율 %f에서도 서가의 양끝까지 옮길 수 있다', (zoom) => {
    const scaled = { ...homeView('2d', long), x: 0, zoom }
    const leftEnd = panView(scaled, 99_999, 0, long)
    const rightEnd = panView(scaled, -99_999, 0, long)
    expect(edges(leftEnd)[0]).toBeGreaterThanOrEqual(24 - 1e-6)
    expect(edges(rightEnd)[1]).toBeLessThanOrEqual(STAGE.width - 24 + 1e-6)
  })

  it('전체 보기에서도 세로로는 기본 배율만큼 옮길 수 있어 카드 위로 올릴 수 있다', () => {
    const { height } = shelfSize(long)
    expect(panView(fitView('2d', long), 0, -9_999, long).y).toBeCloseTo(-height / 2)
    expect(panView(fitView('2d', long), 0, 9_999, long).y).toBeCloseTo(height / 2)
  })

  it('지정한 지점을 확대하면 전체 보기에서 시작해도 그 지점이 그대로다', () => {
    const fit = fitView('2d', long)
    const point = { x: 150, y: 0 }
    const zoomed = zoomView(fit, 3, long, point)
    expect((point.x - zoomed.x) / zoomed.zoom).toBeCloseTo((point.x - fit.x) / fit.zoom)
  })

  it('다 들어오는 서가는 가운데에서 시작하고 1배보다 줄이지 않는다', () => {
    const short = { ...STAGE, booksWidth: 200 }
    expect(homeView('2d', short)).toEqual(initialViewOf('2d'))
    expect(fitZoom(short)).toBe(1)
  })
})

describe('본문의 표시 영역', () => {
  /** 헤더 아래부터 하단 탭 위까지 */
  const view = { top: 57, bottom: 780 }
  const book = { left: 354, top: -137, right: 431, bottom: 121 }
  const moved = (band: { top: number; bottom: number }, distance: number) => ({
    top: band.top + distance,
    bottom: band.bottom + distance,
  })

  it('본문이 올라가 카드 위의 서가가 헤더에 모두 가리면, 확인할 만큼만 내용을 내린다', () => {
    // 카드 상단(40)이 헤더 하단(57)보다 위라 서가를 옮겨서는 보일 자리가 없다.
    const band = { top: -154, bottom: 40 }
    const distance = revealScroll(book, band, view)

    expect(distance).toBe(57 + 64 - 40)
    expect(revealScroll(book, moved(band, distance), view)).toBe(0)
  })

  it('서가가 표시 영역 아래에 있으면 내용을 올린다', () => {
    const band = { top: 760, bottom: 960 }
    expect(revealScroll(book, band, view)).toBe(780 - 64 - 760)
  })

  it.each([
    ['서가가 모두 보임', { top: 257, bottom: 450 }],
    ['일부만 보여도 충분함', { top: -154, bottom: 148 }],
    ['카드 위의 자리가 좁지만 다 보임', { top: 257, bottom: 287 }],
    ['자리가 없음', { top: 300, bottom: 280 }],
  ])('%s이면 본문을 옮기지 않는다', (_label, band) => {
    expect(revealScroll(book, band, view)).toBe(0)
  })

  it('책이 최소 길이보다 낮으면 책 높이만큼만 확보한다', () => {
    expect(revealScroll({ ...book, bottom: book.top + 20 }, { top: -154, bottom: 40 }, view)).toBe(57 + 20 - 40)
  })
})

describe('화면 크기가 바뀐 뒤의 위치', () => {
  const long = { width: 390, height: 580, booksWidth: 1260 }
  const landscape = { width: 428, height: 300, booksWidth: 1260 }
  const smaller = { width: 320, height: 300, booksWidth: 1260 }
  /** 확대해 한쪽 모서리까지 옮긴 3D 보기 */
  const corner = panView(zoomView({ ...INITIAL_VIEW, yaw: 20, pitch: 12 }, 3.842, long), 9_999, -9_999, long)

  it.each([
    ['가로 화면', landscape],
    ['작은 화면', smaller],
  ])('%s의 한계를 벗어난 좌표만 한계까지 옮기고 배율과 각도는 둔다', (_label, stage) => {
    const clamped = clampPan(corner, stage)
    const { width, height } = shelfSize(stage)

    expect(Math.abs(corner.y)).toBeGreaterThan((height * corner.zoom) / 2)
    expect(clamped.y).toBeCloseTo((-height * corner.zoom) / 2)
    expect(Math.abs(clamped.x)).toBeLessThanOrEqual((width * corner.zoom) / 2 + 1e-6)
    expect(clamped).toMatchObject({ zoom: corner.zoom, yaw: 20, pitch: 12 })
  })

  it('한계 안의 위치는 크기가 바뀌어도 그대로다', () => {
    const inside = panView(zoomView(FLAT_VIEW, 2, long), 120, 40, long)
    expect(clampPan(inside, landscape)).toEqual(inside)
    expect(clampPan(inside, long)).toEqual(inside)
  })

  it.each([long, landscape, smaller])('처음 보기와 전체 보기는 이미 한계 안이다', (stage) => {
    expect(clampPan(homeView('2d', stage), stage)).toEqual(homeView('2d', stage))
    expect(clampPan(fitView('3d', stage), stage)).toEqual(fitView('3d', stage))
  })

  it('화면이 넓어져 최소 배율보다 작아진 보기는 배율을 두고 가운데에 둔다', () => {
    const narrow = fitView('2d', smaller)
    const wide = { ...smaller, width: 900 }
    expect(narrow.zoom).toBeLessThan(fitZoom(wide))
    expect(clampPan({ ...narrow, x: 50 }, wide)).toMatchObject({ zoom: narrow.zoom, x: 0 })
  })
})

describe('회전', () => {
  it('처음에는 비스듬하고 정해진 각도를 넘지 않는다', () => {
    expect(INITIAL_VIEW.yaw).not.toBe(0)
    expect(rotateView(INITIAL_VIEW, 10_000, 10_000)).toMatchObject({ yaw: YAW_LIMIT, pitch: MAX_PITCH })
    expect(rotateView(INITIAL_VIEW, -10_000, -10_000)).toMatchObject({ yaw: -YAW_LIMIT, pitch: 0 })
  })

  it('이동과 배율은 바꾸지 않는다', () => {
    const turned = rotateView({ ...INITIAL_VIEW, zoom: 2, x: 5 }, 40, 8)
    expect(turned).toMatchObject({ zoom: 2, x: 5, yaw: INITIAL_VIEW.yaw + 10, pitch: INITIAL_VIEW.pitch + 2 })
  })
})

describe('이동과 확대·축소', () => {
  it('서가를 화면 밖으로 잃어버리지 않는 범위에서 옮기고 각도는 바꾸지 않는다', () => {
    const { width, height } = caseSize(STAGE)
    expect(panView(INITIAL_VIEW, 30, -20, STAGE)).toEqual({ ...INITIAL_VIEW, x: 30, y: -20 })
    expect(panView(INITIAL_VIEW, 9_999, -9_999, STAGE)).toMatchObject({ x: width / 2, y: -height / 2 })
  })

  it('배율은 1배에서 최대 배율 사이다', () => {
    expect(zoomView(INITIAL_VIEW, 100, STAGE).zoom).toBe(MAX_SCENE_ZOOM)
    expect(zoomView(INITIAL_VIEW, 0.01, STAGE).zoom).toBe(1)
  })

  it('지정한 지점 아래를 고정한 채 확대한다', () => {
    const point = { x: 60, y: -40 }
    const zoomed = zoomView(INITIAL_VIEW, 2, STAGE, point)
    // 확대 전에 그 지점에 있던 서가의 위치가 확대 후에도 같은 화면 위치다.
    expect(zoomed.x + point.x * zoomed.zoom).toBeCloseTo(point.x)
    expect(zoomed.y + point.y * zoomed.zoom).toBeCloseTo(point.y)
  })

  it('다시 줄이면 이동도 서가 범위 안으로 돌아온다', () => {
    const far = panView(zoomView(INITIAL_VIEW, 5, STAGE), 9_999, 0, STAGE)
    const back = zoomView(far, 0.01, STAGE)
    expect(Math.abs(back.x)).toBeLessThanOrEqual(caseSize(STAGE).width / 2)
  })
})

describe('고른 책 보이기', () => {
  const area = { left: 12, top: 200, right: 378, bottom: 600 }
  /** 폭 40, 높이 200인 책 */
  const bookAt = (left: number, top: number, width = 40, height = 200) => ({
    left,
    top,
    right: left + width,
    bottom: top + height,
  })
  const moved = (book: ReturnType<typeof bookAt>) => {
    const { dx, dy } = revealShift(book, area)!
    return bookAt(book.left + dx, book.top + dy, book.right - book.left, book.bottom - book.top)
  }

  it.each([
    ['안에 있는', bookAt(100, 300)],
    ['위가 카드 위에 충분히 보이는', bookAt(100, 520)],
    ['아래만 위쪽 영역에 충분히 남은', bookAt(100, 70)],
    ['좌우 가장자리에 일부가 걸친', bookAt(354, 300)],
    ['영역보다 큰', bookAt(0, 0, 400, 900)],
  ])('%s 책은 옮기지 않는다', (_label, book) => {
    expect(revealShift(book, area)).toBeNull()
  })

  it('아래로 벗어난 책은 세로로만, 윗부분이 보일 만큼만 올린다', () => {
    expect(revealShift(bookAt(100, 969), area)).toEqual({ dx: 0, dy: 600 - 64 - 969 })
    // 카드에 조금만 걸쳐 보이는 책도 확인할 만큼 올린다.
    expect(moved(bookAt(100, 590)).top).toBe(600 - 64)
  })

  it('위, 왼쪽, 오른쪽으로 벗어난 책은 가까운 가장자리까지만 옮긴다', () => {
    expect(moved(bookAt(100, -400)).bottom).toBe(200 + 64)
    expect(moved(bookAt(-300, 300)).right).toBe(12 + 24)
    expect(moved(bookAt(900, 300)).left).toBe(378 - 24)
  })

  it('가로와 세로가 모두 벗어나면 함께 옮기고, 옮긴 뒤에는 다시 옮기지 않는다', () => {
    const shifted = moved(bookAt(-500, 969, 8, 100))
    expect([shifted.right - 12, 600 - shifted.top]).toEqual([8, 64])
    expect(revealShift(shifted, area)).toBeNull()
  })

  it('책이나 영역이 최소 길이보다 작으면 가능한 만큼 보이게 한다', () => {
    expect(moved(bookAt(100, 900, 5, 40))).toMatchObject({ top: 560, bottom: 600 })
    const narrow = { left: 12, top: 100, right: 378, bottom: 130 }
    const { dy } = revealShift(bookAt(100, 400), narrow)!
    expect(400 + dy).toBe(100)
  })

  it('옮겨도 배율과 각도는 그대로다', () => {
    const view = panView(zoomView({ ...INITIAL_VIEW, yaw: 20, pitch: 12 }, 2.74, STAGE), 0, 400, STAGE)
    const shifted = panView(view, 0, -383, STAGE)
    expect(shifted).toEqual({ ...view, y: view.y - 383 })
  })

  it('이전·다음은 끝에서 멈추고, 상태 항목은 처음으로 돌아간다', () => {
    const ids = [11, 12, 13]
    expect([neighborOf(ids, 11, -1), neighborOf(ids, 11, 1), neighborOf(ids, 13, 1), neighborOf(ids, 99, 1)]).toEqual([
      null,
      12,
      null,
      null,
    ])
    expect([cycleNext(ids, null), cycleNext(ids, 11), cycleNext(ids, 13), cycleNext(ids, 99), cycleNext([], null)]).toEqual(
      [11, 12, 11, 11, null],
    )
  })
})
