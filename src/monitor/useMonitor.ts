import { useSyncExternalStore } from 'react'

const query = '(min-width: 768px)'
function subscribe(callback: () => void) {
  const screen = window.matchMedia(query)
  screen.addEventListener('change', callback)
  return () => screen.removeEventListener('change', callback)
}

export function useMonitor() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false)
}
