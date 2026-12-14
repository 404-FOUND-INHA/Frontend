import { describe, expect, it } from 'vitest'
import { seasonIndexAt, seasons } from './index'

describe('홈 도서관 사진', () => {
  it.each([
    ['2026-02-28', '겨울', '봄'],
    ['2026-05-31', '봄', '여름'],
    ['2026-08-31', '여름', '가을'],
    ['2026-11-30', '가을', '겨울'],
    ['2026-12-31', '겨울', '겨울'],
  ])('서울 기준 %s 자정 전후에 해당 계절을 표시한다', (date, before, after) => {
    const midnight = Date.parse(`${date}T15:00:00Z`)
    expect(seasons[seasonIndexAt(midnight - 1)].name).toBe(before)
    expect(seasons[seasonIndexAt(midnight)].name).toBe(after)
  })
})
