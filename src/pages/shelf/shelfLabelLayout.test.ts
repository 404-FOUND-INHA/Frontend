import { describe, expect, it } from 'vitest'
import { shelfLabelLayout } from './shelfLabelLayout'

describe.each([[90, 25], [25, 90], [140, 39], [31, 112], [100, 100]])('%d × %d 서가', (width, height) => {
  it.each([0, 1, 2, 3, 4])('상태 표시 %i개와 코드가 겹치거나 서가 밖으로 나가지 않는다', (count) => {
    for (const code of ['C-01', 'C-12345', '자연과학-02', 'W'.repeat(47) + '-09', '긴'.repeat(47) + '-10']) {
      const { text, textLength, fontSize, rotate, left, top, gap, columns, mark } = shelfLabelLayout(code, width, height, count)
      if (code === 'C-01') expect(text).toBe(code)
      if (code.length === 50) expect(text).toMatch(/….*(09|10)$/)
      const halfX = (rotate ? fontSize : textLength) / 2
      const halfY = (rotate ? textLength : fontSize) / 2
      expect(halfX).toBeLessThan(width / 2)
      expect(halfY).toBeLessThan(height / 2)
      for (let i = 0; i < count; i++) {
        const x = left + (i % columns) * (mark + gap)
        const y = top + Math.floor(i / columns) * (mark + gap)
        expect(x + mark < -halfX || y + mark < -halfY).toBe(true)
        expect(x).toBeGreaterThan(-width / 2)
        expect(y).toBeGreaterThan(-height / 2)
        expect(x + mark).toBeLessThan(width / 2)
        expect(y + mark).toBeLessThan(height / 2)
      }
    }
  })
})
