import { describe, expect, it } from 'vitest'
import type { SpineRegion } from '@/api/shelfCapture'
import { arrangeSpines, captureFrame, outlinePoints, placeExpectedSpines, placeLabels } from './captureLayout'

const region: SpineRegion = {
  observationId: 72,
  bbox: { left: 100, top: 0, right: 150, bottom: 200 },
  polygon: [[120, 0], [150, 200], [100, 200]],
}

describe('조치 후 사진 배치', () => {
  const spine = (observationId: number, left: number, right: number): SpineRegion => ({
    observationId, bbox: { left, right, top: 10, bottom: 180 },
  })
  const second = spine(4, 150, 170)
  const third = spine(5, 170, 200)
  const fourth = spine(6, 200, 240)
  const source = [region, second, third, fourth]

  it('촬영 원본과 다각형을 보존하며 이동한 책과 밀린 책의 선택 영역을 함께 바꾼다', () => {
    const before = structuredClone(source)
    const placed = arrangeSpines(source, [4, 5, 72, 6])!
    expect(placed.map(({ source, bbox }) => [source.observationId, bbox.left, bbox.right])).toEqual([
      [4, 100, 120], [5, 120, 150], [72, 150, 200], [6, 200, 240],
    ])
    expect(placed[2].source).toBe(region)
    expect(placed[2].bbox).toMatchObject({ top: 0, bottom: 200 })
    expect(source).toEqual(before)
  })

  it('사진 배열 순서와 무관하게 좌우 여러 권의 이동을 반영하고, 원래 순서라면 합성하지 않는다', () => {
    expect(arrangeSpines([...source].reverse(), [72, 4, 5, 6])).toBeNull()
    const pieces = arrangeSpines([...source].reverse(), [6, 5, 72, 4])!
    expect(pieces.map(piece => piece.source.observationId)).toEqual([6, 5, 72, 4])
    expect(pieces.map(piece => piece.bbox.left)).toEqual([100, 140, 170, 220])
  })

  it('사진에 없는 관측은 건너뛰고 검토에서 제외한 책등은 다른 관측으로 바꾸지 않는다', () => {
    const pieces = arrangeSpines(source, [5, 1000, 72, 6])!
    expect(pieces.map(piece => piece.source.observationId)).toEqual([5, 4, 72, 6])
    expect(arrangeSpines(source, [1000, 72])).toBeNull()
    expect(arrangeSpines(source, [5, 5, 4])).toBeNull()
  })

  it('겹친 경계 상자는 구간 안에 맞추고 빈자리가 있으면 책을 늘리지 않는다', () => {
    const packed = arrangeSpines([region, spine(4, 140, 170)], [4, 72])!
    expect(packed[0].bbox.right).toBe(packed[1].bbox.left)
    expect(packed[1].bbox.right).toBeCloseTo(170)
    const spaced = arrangeSpines([region, fourth], [6, 72])!
    expect(spaced.map(piece => [piece.bbox.left, piece.bbox.right])).toEqual([[100, 140], [190, 240]])
  })
})

describe('정면 사진의 소재불명 예상 위치', () => {
  const book = (id: number) => ({ kind: 'book' as const, id })
  const missing = (id: number) => ({ kind: 'expected' as const, id })
  const next = { observationId: 8, bbox: { left: 148, right: 190, top: 20, bottom: 190 } }
  const capture = { width: 320, height: 220, spines: [region, next] }
  const pieces = capture.spines.map(source => ({ source, bbox: source.bbox }))
  const frame = captureFrame(capture, false)
  const order = [book(72), missing(8), book(8)]

  it('겹친 책등을 나누고 점선 양쪽에 간격을 확보한다. 원본 인식 영역은 유지한다', () => {
    const before = structuredClone(pieces)
    const { pieces: placed, expected } = placeExpectedSpines(pieces, order, frame)
    expect(expected).toHaveLength(1)
    const [{ candidateId, bbox }] = expected
    expect(candidateId).toBe(8)
    expect(bbox).toMatchObject({ top: 20, bottom: 190 })
    expect(bbox.left).toBeGreaterThan(placed[0].bbox.right)
    expect(bbox.right).toBeLessThan(placed[1].bbox.left)
    expect(placed[0].source).toBe(region)
    expect(pieces).toEqual(before)
  })

  it.each([829, 480, 280])('E-01의 008·010 사이 점선과 상태 표지가 %ipx 화면에서 서로 닿지 않는다', width => {
    const view = { x: 0, y: 0, width: 829, height: 751 }
    const source = [[44, 605], [605, 709], [709, 785]].map(([left, right], i) => {
      const bbox = { left, right, top: 146, bottom: 733 }
      return { source: { observationId: i + 1, bbox }, bbox }
    })
    const targets = [book(1), book(2), missing(9), book(3)]
    const layout = placeExpectedSpines(source, targets, view, view.width / width)
    const [first, prev, next] = layout.pieces
    const slot = layout.expected[0].bbox
    const scale = width / view.width
    expect((slot.left - prev.bbox.right) * scale).toBeGreaterThan(7)
    expect((next.bbox.left - slot.right) * scale).toBeGreaterThan(7)
    expect(first.bbox.left).toBeGreaterThanOrEqual(0)
    expect(next.bbox.right).toBeLessThanOrEqual(view.width)
    if (width === 829) expect(prev.bbox.right - prev.bbox.left).toBeCloseTo(104)
    const labels = placeLabels(layout.pieces.map(({ source, bbox }) => ({
      region: { ...source, bbox }, label: source.observationId === 2 ? '폐기 검토' : '정상',
    })), view, width, layout.expected)
    expect(labels.get(2)!.left + labels.get(2)!.width).toBeLessThan(slot.left * scale)
    expect(labels.get(3)!.left).toBeGreaterThan(slot.right * scale)
  })

  it('충분한 여백이 있으면 실제 사진의 책을 합성하지 않는다', () => {
    const spaced = [pieces[0], { source: next, bbox: { ...next.bbox, left: 210, right: 252 } }]
    const layout = placeExpectedSpines(spaced, order, captureFrame(capture, true))
    expect(layout.pieces).toBe(spaced)
    expect(layout.expected[0].bbox.left).toBeGreaterThan(150)
    expect(layout.expected[0].bbox.right).toBeLessThan(210)
  })

  it('양끝과 연속 누락의 점선을 화면 안에 순서대로 나란히 둔다', () => {
    const targets = [missing(1), book(72), missing(2), missing(3), book(8), missing(4)]
    const { pieces: placed, expected } = placeExpectedSpines(pieces, targets, frame)
    expect(expected.map(s => s.candidateId)).toEqual([1, 2, 3, 4])
    const row = [expected[0], placed[0], expected[1], expected[2], placed[1], expected[3]]
    for (const [i, { bbox }] of row.entries()) {
      expect(bbox.left).toBeGreaterThan(row[i - 1]?.bbox.right ?? frame.x)
      expect(bbox.right).toBeGreaterThan(bbox.left)
      expect(bbox.right).toBeLessThanOrEqual(frame.x + frame.width)
    }
  })

  it('조치 후에는 이동한 위치를 따르고 촬영 원본에서 순서가 다르면 틀린 자리를 표시하지 않는다', () => {
    const swapped = [book(8), missing(1), book(72)]
    const arranged = arrangeSpines(capture.spines, [8, 72])!
    const { pieces: placed, expected } = placeExpectedSpines(arranged, swapped, frame)
    expect(placed.map(p => p.source.observationId)).toEqual([8, 72])
    expect(expected[0].bbox.left).toBeGreaterThan(placed[0].bbox.right)
    expect(expected[0].bbox.right).toBeLessThan(placed[1].bbox.left)
    expect(placeExpectedSpines(pieces, swapped, frame).expected).toEqual([])
  })

  it('인식 영역이 없거나 사이에 다른 책이 있으면 임의로 표시하지 않는다', () => {
    expect(placeExpectedSpines(pieces.slice(1), order, frame).expected).toEqual([])
    const other = { ...region, observationId: 9, bbox: { ...region.bbox, left: 142, right: 158 } }
    expect(placeExpectedSpines([...pieces, { source: other, bbox: other.bbox }], order, frame).expected).toEqual([])
    expect(placeExpectedSpines(pieces, [book(72), book(8)], frame)).toEqual({ pieces, expected: [] })
  })
})

describe('촬영 원본 위의 책등', () => {
  it('다각형이 있으면 해당 윤곽선을, 없으면 이전 버전의 사각형을 사용한다', () => {
    expect(outlinePoints(region)).toBe('120,0 150,200 100,200')
    expect(outlinePoints({ ...region, polygon: null })).toBe('100,0 150,0 150,200 100,200')
  })

  it('책등 확대 시 전체 책등을 포함하고 사진을 벗어나지 않는다', () => {
    const capture = { width: 300, height: 200, spines: [region] }
    expect(captureFrame(capture, false)).toEqual({ x: 88, y: 0, width: 74, height: 200 })
    expect(captureFrame(capture, true)).toEqual({ x: 0, y: 0, width: 300, height: 200 })
  })

  it('좁은 책등이 나란히 있을 때 상태 표지의 위치를 관측 ID로 구분해 겹치지 않게 한다', () => {
    const next = { observationId: 3, bbox: { ...region.bbox, left: 150, right: 178 } }
    const labels = placeLabels([{ region, label: '오배치' }, { region: next, label: '검토 필요' }],
      { x: 0, y: 0, width: 300, height: 200 }, 260)
    const first = labels.get(72)!
    expect(labels.get(3)!.top).toBeGreaterThan(first.top + first.height)
  })

  it('한 줄만 들어가는 작은 영역에서는 검토 안내를 먼저 배치한다', () => {
    const next = { observationId: 3, bbox: { ...region.bbox, left: 150, right: 178 } }
    const labels = placeLabels([{ region, label: '정상' }, { region: next, label: '검토 필요' }],
      { x: 0, y: 0, width: 900, height: 200 }, 160)
    expect(labels.has(3)).toBe(true)
    expect(labels.has(72)).toBe(false)
  })
})
