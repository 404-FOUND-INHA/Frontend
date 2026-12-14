import { useState } from 'react'
import { seasonIndexAt, seasons } from '@/assets/seasons'
import { useMonitor } from '@/monitor/useMonitor'

const mobilePhotos = seasons.map(photo => ({ ...photo, src: photo.mobile }))

/** 로그인과 홈에서 같은 계절과 해상도의 URL을 공유한다. */
export function useLibraryPhotos() {
  const [first] = useState(() => seasonIndexAt(Date.now()))
  const photos = useMonitor() ? seasons : mobilePhotos
  return { first, photos }
}
