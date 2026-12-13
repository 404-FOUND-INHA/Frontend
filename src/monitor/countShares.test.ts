import { describe, expect, it } from 'vitest'
import { countShares } from './countShares'

describe('모니터 분석 결과와 폐기 검토 비율', () => {
  it('관측 합계는 그래프에 중복해서 더하지 않는다', () => {
    expect(countShares([9, 1, 0], 10)).toEqual(['90%', '10%', '0%'])
    expect(countShares([10, 0, 0], 10)).toEqual(['100%', '0%', '0%'])
  })
  it('폐기 후보와 확정 권수 합계를 기준으로 소수 첫째 자리까지 표시한다', () => {
    expect(countShares([21, 6], 27)).toEqual(['77.8%', '22.2%'])
  })
  it('희소한 결과를 반올림으로 없애지 않는다', () => {
    expect(countShares([9999, 1], 10000)).toEqual(['>99.9%', '<0.1%'])
  })
  it('분모가 없거나 상태별 합계가 다르면 비율을 생략한다', () => {
    expect(countShares([0, 0, 0], 0)).toBeNull()
    expect(countShares([9, 2, 0], 10)).toBeNull()
  })
})
