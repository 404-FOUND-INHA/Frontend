import { describe, expect, it } from 'vitest'
import type { SpineRegion } from '@/api/shelfCapture'
import { captureFrame, outlinePoints, placeLabels } from './captureLayout'

const region: SpineRegion = {
  observationId: 72,
  bbox: { left: 100, top: 0, right: 150, bottom: 200 },
  polygon: [[120, 0], [150, 200], [100, 200]],
}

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
