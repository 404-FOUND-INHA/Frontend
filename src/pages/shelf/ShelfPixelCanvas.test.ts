import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { homeSessionsQueryOptions, OPEN_SESSION_STATUSES } from '@/hooks/home/homeQueries'
import { getScanStore } from '@/mocks/scan/store'
import { projectRoom } from '@/pages/scan/roomPixels'
import type { PlacedShelf } from './ShelfMapCanvas'
import ShelfPixelCanvas from './ShelfPixelCanvas'
import { shelfShape } from './mapGeometry'
import { pixelLabels, pixelShape, shelfOutline } from './pixelGeometry'

const store = getScanStore()
const waiting = store.getSession(1)
const previous = store.getSession(5)
const shelves: PlacedShelf[] = store.getShelves({ zone: waiting.zone! }).map((shelf) => ({
  shape: shelfShape(shelf)!,
  label: shelf.shelfCode + ' 서가',
  entry: {
    shelf, shelfId: shelf.id, shelfCode: shelf.shelfCode, placed: true, inspection: 'observed',
    counts: null, missing: null, disposal: null, disposalSelected: 0, normal: null, movedCandidates: 0,
    markers: ['misplaced', 'missing', 'reviewRequired', 'disposal'],
  },
}))

function render(floorNo: number | null) {
  const client = new QueryClient()
  client.setQueryData(homeSessionsQueryOptions(OPEN_SESSION_STATUSES).queryKey, [waiting])
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(ShelfPixelCanvas, {
      zone: waiting.zone!, floorNo, session: previous, shelves,
      selectedId: shelves[0].entry.shelfId, onSelect: () => {},
    })))
  client.clear()
  return html
}

describe('서가 픽셀 뷰', () => {
  it('첫 촬영 대기 중에도 최근 결과의 선택과 알림을 유지하며 카메라를 표시한다', () => {
    const html = render(waiting.floorNo)
    expect(html).toContain('data-actor="camera"')
    expect(html).toContain('점검 진행 중 · 이전 결과 표시')
    expect(html).toContain('aria-pressed="true" aria-label="A-01 서가"')
    expect(html).toContain('data-markers="misplaced missing reviewRequired disposal"')
    expect(html).not.toContain('room-librarian')
  })

  it('이름이 같아도 다른 층의 촬영 대기 상태를 가져오지 않는다', () => {
    const html = render(4)
    expect(html).not.toContain('점검 진행 중')
    expect(html).toContain('room-librarian')
  })

  it.each([0, 30, 90, 135])('%i도 회전한 서가의 클릭 영역과 선택 범위가 일치한다', (rotation) => {
    const room = projectRoom([{ ...shelves[0].shape, id: 1, code: 'A-01', rotation }])
    const shelf = room.shelves[0]
    const shape = pixelShape(shelf, room.h)
    const points = shelfOutline(shelf, room.h).split(' ').map((p) => p.split(',').map(Number))
    const xs = points.map(([x]) => x)
    const ys = points.map(([, y]) => y)
    expect(Math.min(...xs)).toBeCloseTo(shape.cx - shape.width / 2)
    expect(Math.max(...xs)).toBeCloseTo(shape.cx + shape.width / 2)
    expect(Math.min(...ys)).toBeCloseTo(shape.cy - shape.depth / 2)
    expect(Math.max(...ys)).toBeCloseTo(shape.cy + shape.depth / 2)
  })

  it('좁은 화면에서는 선택한 긴 이름을 우선하고 확대하면 나머지 이름을 다시 표시한다', () => {
    const second = { ...shelves[1], entry: { ...shelves[1].entry, shelfCode: '인문과학자료실 보존서가 A-02' } }
    const items = [shelves[0], second]
    const labels = (scale: number) => pixelLabels(items, { x: 0, y: 0, scale }, { width: 320, height: 600 },
      second.entry.shelfId, true)
    expect(labels(0.15)).toMatchObject([{ entry: { shelfId: second.entry.shelfId }, compact: false }])
    expect(labels(1).filter((l) => !l.compact)).toHaveLength(2)
  })
})
