import { describe, expect, it } from 'vitest'
import { initialSlides, nextSlide, updateSlides } from './seasonSlides'

describe('로그인 사계절 배경', () => {
  const winter = initialSlides(3)
  const visible = updateSlides(winter, { type: 'ready', index: 3 })
  const warming = updateSlides(visible, { type: 'preload', index: 0 })

  it('처음에는 현재 계절 한 장만 요청하고 다음 계절을 준비해도 바로 바꾸지 않는다', () => {
    expect(winter.status).toEqual({ 3: 'loading' })
    expect(nextSlide(winter)).toBe(0)
    expect(warming.status).toEqual({ 3: 'ready', 0: 'loading' })
    const warmed = updateSlides(warming, { type: 'ready', index: 0 })
    expect(warmed.current).toBe(3)
    expect(updateSlides(warmed, { type: 'select', index: 0 })).toMatchObject({ current: 0, previous: 3 })
  })

  it('전환 시점이 지나도 디코딩을 마쳐야 이전 배경 위에 새 사진이 뜬다', () => {
    const waiting = updateSlides(warming, { type: 'select', index: 0 })
    expect(waiting.current).toBe(3)
    expect(updateSlides(waiting, { type: 'ready', index: 0 })).toMatchObject({ current: 0, previous: 3 })
  })

  it('다른 계절을 직접 선택한 뒤 늦게 도착한 요청은 화면을 바꾸지 않는다', () => {
    const first = updateSlides(visible, { type: 'select', index: 2 })
    const second = updateSlides(first, { type: 'select', index: 1 })
    const chosen = updateSlides(second, { type: 'ready', index: 1 })
    expect(updateSlides(chosen, { type: 'ready', index: 2 }).current).toBe(1)
  })

  it('기다리던 전환을 취소하면 요청이 끝나도 현재 사진이 유지된다', () => {
    const waiting = updateSlides(warming, { type: 'select', index: 0 })
    const stopped = updateSlides(waiting, { type: 'cancel' })
    expect(updateSlides(stopped, { type: 'ready', index: 0 }).current).toBe(3)
  })

  it('실패한 사진을 건너뛰고 기존 사진을 유지한다', () => {
    const waiting = updateSlides(warming, { type: 'select', index: 0 })
    const failed = updateSlides(waiting, { type: 'failed', index: 0 })
    expect(failed.current).toBe(3)
    expect(failed.pending).toBeUndefined()
    expect(nextSlide(failed)).toBe(1)
  })

  it('첫 사진부터 모두 실패해도 무한 재요청하지 않는다', () => {
    let state = winter
    for (const index of [3, 0, 1, 2]) {
      expect(state.status[index]).toBe('loading')
      state = updateSlides(state, { type: 'failed', index })
    }
    expect(nextSlide(state)).toBeUndefined()
    expect(Object.values(state.status)).toEqual(Array(4).fill('failed'))
  })
})
