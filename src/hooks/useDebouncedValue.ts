import { useEffect, useRef, useState } from 'react'

/**
 * 값이 delay(ms) 동안 바뀌지 않으면 그 값을 돌려준다. 같은지 비교는 key로 한다(객체를 매번 새로 만들어도 내용이 같으면 기다리지 않는다).
 * 처음에는 기다리지 않고 바로 값을 쓴다.
 */
export function useDebouncedValue<T>(value: T, key: string, delay: number): { value: T; key: string } {
  const [settled, setSettled] = useState({ value, key })
  // 타이머가 끝날 때 쓸 최신 값. key가 같으면 내용이 같으므로 값이 바뀌어도 타이머를 다시 시작하지 않는다.
  const latest = useRef(value)
  useEffect(() => {
    latest.current = value
  })
  useEffect(() => {
    if (key === settled.key) return
    const timer = setTimeout(() => setSettled({ value: latest.current, key }), delay)
    return () => clearTimeout(timer)
  }, [key, delay, settled.key])
  return settled
}
