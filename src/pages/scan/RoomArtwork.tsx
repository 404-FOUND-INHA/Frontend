import { useLayoutEffect, useRef } from 'react'
import ReviewLibrarian from './ReviewLibrarian'
import { renderRoom, ROOM_HEIGHT, ROOM_WIDTH, type Layout } from './roomPixels'
import './roomArtwork.css'

type Props = {
  layout: Layout
  actor: 'camera' | 'librarian' | null
  alerts: readonly { id: number }[]
}

/** 점검 화면과 서가 탭이 같은 배치와 동선을 그린다. 인터랙션은 화면별로 겹쳐 놓는다. */
export default function RoomArtwork({ layout, actor, alerts }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const waiting = actor === 'camera'
  useLayoutEffect(() => {
    if (canvas.current) return renderRoom(canvas.current, layout, waiting)
  }, [layout, waiting])

  return (
    <>
      <canvas ref={canvas} width={ROOM_WIDTH} height={ROOM_HEIGHT} aria-hidden="true" />
      {actor === 'librarian' && <ReviewLibrarian layout={layout} alerts={alerts} />}
    </>
  )
}
