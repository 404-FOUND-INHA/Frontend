import { useState } from 'react'

type Preference = 'home-trend-zone' | 'shelf-view'

// 저장소가 차단된 브라우저에서도 앱 안의 탭 이동은 유지한다.
const fallback = new Map<string, string>()

export function useViewPreference(preference: Preference) {
  const key = `libsync:${preference}`
  const [value, setValue] = useState(() => {
    try {
      return fallback.get(key) ?? sessionStorage.getItem(key)
    } catch {
      return null
    }
  })

  function save(next: string) {
    setValue(next)
    try {
      sessionStorage.setItem(key, next)
      fallback.delete(key)
    } catch {
      fallback.set(key, next)
    }
  }

  return [value, save] as const
}
