import type { Size } from '../mapGeometry'

// 서가(2D·3D)의 화면 조작 계산(순수 함수). 각도는 도, 이동(x, y)은 화면 중심에서 벗어난 px이다.
// 책을 고르는 순서의 계산도 여기에 둔다.

export interface SceneView {
  /** 좌우 회전 */
  yaw: number
  /** 위에서 내려다보는 정도 */
  pitch: number
  zoom: number
  x: number
  y: number
}

/** 입체감이 보이도록 살짝 비스듬하게 시작한다. */
export const INITIAL_VIEW: SceneView = { yaw: -14, pitch: 6, zoom: 1, x: 0, y: 0 }
/** 정면에서 바라보는 2D 보기의 처음 상태. 회전하지 않는다. */
export const FLAT_VIEW: SceneView = { ...INITIAL_VIEW, yaw: 0, pitch: 0 }
export type Dimension = '2d' | '3d'
export const initialViewOf = (dimension: Dimension): SceneView => (dimension === '2d' ? FLAT_VIEW : INITIAL_VIEW)
export const YAW_LIMIT = 35
export const MAX_PITCH = 20
export const MAX_SCENE_ZOOM = 5
export const ZOOM_STEP = 1.4
const DEGREES_PER_PX = 0.25

/** 서가의 가로 ÷ 세로 */
const CASE_ASPECT = 0.82
const MIN_CASE_WIDTH = 160
/** 서가 폭에 대한 옆판 두께의 비율 */
const WALL_RATIO = 0.035
/** 서가의 좌우에 남기는 여백 */
const SIDE_MARGIN = 24
/** 서가 위아래에 비우는 높이의 합. 절반이 위의 조작 버튼 자리다. */
const VERTICAL_RESERVE = 112

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

export interface CaseSize {
  width: number
  height: number
  depth: number
}

/** 책이 적은 서가의 크기. 좌우에 여백을 두고, 위의 조작 버튼과 겹치지 않는 높이에 맞춘다. */
export function caseSize(stage: Size): CaseSize {
  const width = Math.max(MIN_CASE_WIDTH, Math.min(stage.width - SIDE_MARGIN * 2, (stage.height - VERTICAL_RESERVE) * CASE_ASPECT))
  return { width, height: width / CASE_ASPECT, depth: width * 0.14 }
}

/** 화면 크기와 가운데 단의 책이 차지하는 길이. 서가의 폭은 둘 중 넓은 쪽에 맞춘다. */
export type Stage = Size & { booksWidth?: number }

export interface ShelfSize extends CaseSize {
  /** 옆판의 두께 */
  wall: number
}

/** 확대하지 않은(기본 배율) 서가의 크기. 책이 많으면 높이는 두고 가로로 늘어난다. */
export function shelfSize(stage: Stage): ShelfSize {
  const base = caseSize(stage)
  const wall = base.width * WALL_RATIO
  return { ...base, wall, width: Math.max(base.width, (stage.booksWidth ?? 0) + wall * 2) }
}

/** 좌우 여백을 뺀 폭 */
const viewWidth = (stage: Size) => stage.width - SIDE_MARGIN * 2

/** 서가 전체가 가로로 들어오는 배율. 기본 배율에서 들어오면 1이다. 최소 배율이기도 하다. */
export function fitZoom(stage: Stage): number {
  return Math.min(1, viewWidth(stage) / shelfSize(stage).width)
}

/** 처음 보기: 기본 배율에서 서가의 왼쪽 끝부터. 다 들어오면 가운데에 둔다. */
export function homeView(dimension: Dimension, stage: Stage): SceneView {
  return { ...initialViewOf(dimension), x: Math.max(0, (shelfSize(stage).width - viewWidth(stage)) / 2) }
}

/** 전체 보기: 서가 전체가 가운데에 들어온다. */
export function fitView(dimension: Dimension, stage: Stage): SceneView {
  return { ...initialViewOf(dimension), zoom: fitZoom(stage) }
}

/** 전체 보기의 배율과 위치인가. 각도는 보지 않는다. */
export function isFitView({ zoom, x, y }: SceneView, stage: Stage): boolean {
  return Math.abs(zoom - fitZoom(stage)) < 1e-3 && Math.abs(x) < 0.5 && Math.abs(y) < 0.5
}

/**
 * 서가의 중심이 화면 중심에서 서가 절반보다 멀어지지 않게 한다(서가를 잃어버리지 않는다).
 * 긴 서가를 기본 배율보다 줄이면 가로 한계를 좁혀, 양끝까지는 갈 수 있으면서 전체 보기에서 가운데에 오게 한다.
 * 위치만 바꾸며, 한계 안의 위치와 배율·각도는 그대로다.
 */
export function clampPan(view: SceneView, stage: Stage): SceneView {
  const { width, height } = shelfSize(stage)
  const half = (width * view.zoom) / 2
  const fit = fitZoom(stage)
  let limitX = half
  if (fit < 1 && view.zoom < 1) {
    // 양끝이 화면에 들어오는 데 필요한 거리
    const needed = Math.max(0, half - viewWidth(stage) / 2)
    limitX = needed + (half - needed) * clamp((view.zoom - fit) / (1 - fit), 0, 1)
  }
  // 줄인 서가도 아래의 카드 위로 올려 볼 수 있게, 세로 한계는 기본 배율보다 좁히지 않는다.
  const limitY = (height * Math.max(1, view.zoom)) / 2
  return { ...view, x: clamp(view.x, -limitX, limitX), y: clamp(view.y, -limitY, limitY) }
}

export function rotateView(view: SceneView, dx: number, dy: number): SceneView {
  return {
    ...view,
    yaw: clamp(view.yaw + dx * DEGREES_PER_PX, -YAW_LIMIT, YAW_LIMIT),
    pitch: clamp(view.pitch + dy * DEGREES_PER_PX, 0, MAX_PITCH),
  }
}

export function panView(view: SceneView, dx: number, dy: number, stage: Stage): SceneView {
  return clampPan({ ...view, x: view.x + dx, y: view.y + dy }, stage)
}

/** point(화면 중심 기준) 아래의 지점을 고정한 채 확대·축소한다. */
export function zoomView(view: SceneView, factor: number, stage: Stage, point = { x: 0, y: 0 }): SceneView {
  const zoom = clamp(view.zoom * factor, fitZoom(stage), MAX_SCENE_ZOOM)
  const ratio = zoom / view.zoom
  return clampPan(
    { ...view, zoom, x: point.x - (point.x - view.x) * ratio, y: point.y - (point.y - view.y) * ratio },
    stage,
  )
}

/** 화면 좌표의 영역 */
export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** 고른 책이 보인다고 할 최소 길이(px). 책이나 영역이 더 작으면 그 길이다. */
const MIN_VISIBLE = { width: 24, height: 64 }

/** 한 축에서 책이 최소 길이만큼 영역에 들어오도록 옮길 가장 짧은 거리. 이미 들어와 있으면 0 */
function axisShift(start: number, end: number, from: number, to: number, minimum: number): number {
  const needed = Math.max(0, Math.min(minimum, end - start, to - from))
  if (Math.min(end, to) - Math.max(start, from) >= needed - 0.5) return 0
  return start + end < from + to ? from + needed - end : to - needed - start
}

/** 보이는 영역(area)에서 책(book)을 확인할 수 있게 옮길 화면 거리. 이미 보이면 null */
export function revealShift(book: Box, area: Box): { dx: number; dy: number } | null {
  const dx = axisShift(book.left, book.right, area.left, area.right, MIN_VISIBLE.width)
  const dy = axisShift(book.top, book.bottom, area.top, area.bottom, MIN_VISIBLE.height)
  return dx === 0 && dy === 0 ? null : { dx, dy }
}

/**
 * 본문의 표시 영역(view)에 책을 확인할 만큼의 서가가 들어오도록 본문 내용을 옮길 가장 짧은 세로 거리.
 * band는 조작 버튼과 카드에 가리지 않는 서가의 세로 범위다. 양수면 내용을 아래로(위쪽을 보이게), 음수면 위로 옮긴다.
 * 이미 들어와 있거나 서가를 옮겨도 늘릴 수 없으면 0
 */
export function revealScroll(book: Box, band: Pick<Box, 'top' | 'bottom'>, view: Pick<Box, 'top' | 'bottom'>): number {
  if (band.bottom <= band.top) return 0
  return axisShift(band.top, band.bottom, view.top, view.bottom, Math.min(MIN_VISIBLE.height, book.bottom - book.top))
}

/** 순서에서 앞(-1)이나 뒤(1)의 항목. 끝이거나 current가 없으면 null */
export function neighborOf<T>(items: readonly T[], current: T, step: 1 | -1): T | null {
  const index = items.indexOf(current)
  return index < 0 ? null : (items[index + step] ?? null)
}

/** current 다음의 항목. 없거나 끝이면 처음부터 고른다. */
export function cycleNext(ids: readonly number[], current: number | null): number | null {
  if (ids.length === 0) return null
  return ids[(current === null ? 0 : ids.indexOf(current) + 1) % ids.length]
}
