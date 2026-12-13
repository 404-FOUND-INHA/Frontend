import { useState } from 'react'
import type { Dimension, SceneView } from './sceneView'

type Mode = 'rotate' | 'move'

/** 서가 상세가 열려 있는 동안에는 미리보기와 본 화면이 같은 시점을 쓴다. */
export function useShelfCamera() {
  const [dimension, setDimension] = useState<Dimension>('2d')
  /** 사용자가 바꾼 보기. null이면 처음 보기이며 화면 크기와 도서를 따라간다. */
  const [moved, setView] = useState<SceneView | null>(null)
  const [mode, setMode] = useState<Mode>('rotate')
  return { dimension, setDimension, moved, setView, mode, setMode }
}
