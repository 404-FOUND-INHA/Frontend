import { queryOptions, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { getShelfCapture } from '@/api/shelfCapture'
import { useAuthSessionKey } from './authSession'
import { isRequestableId } from './queryKeys'

export function shelfCaptureOptions(auth: string | null, sessionId: number, shelfId: number) {
  return queryOptions({
    queryKey: ['scan', 'shelfCapture', auth, sessionId, shelfId],
    queryFn: ({ signal }) => getShelfCapture(sessionId, shelfId, signal),
    enabled: isRequestableId(sessionId) && isRequestableId(shelfId),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  })
}

export function useShelfCapture(sessionId: number, shelfId: number, hasObservations: boolean) {
  const options = shelfCaptureOptions(useAuthSessionKey(), sessionId, shelfId)
  const enabled = hasObservations && options.enabled
  const query = useQuery({ ...options, enabled })
  const [loaded, setLoaded] = useState<{ image: Blob; url: string | null }>()
  const image = query.data?.image
  useEffect(() => {
    if (!image) return
    const url = URL.createObjectURL(image)
    const photo = new Image()
    photo.onload = () => setLoaded({ image, url })
    photo.onerror = () => setLoaded({ image, url: null })
    photo.src = url
    return () => {
      photo.onload = photo.onerror = null
      photo.removeAttribute('src')
      URL.revokeObjectURL(url)
    }
  }, [image])

  const url = loaded && loaded.image === image ? loaded.url : undefined
  return {
    capture: query.data && url ? { ...query.data, url } : null,
    loading: enabled && (query.isFetching || (!!image && url === undefined)),
    failed: query.isError || url === null,
    retry: query.refetch,
  }
}
