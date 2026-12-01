import type { KeyboardEvent } from 'react'

/** 입력창의 Esc는 시트를 닫지 않는다. */
export const keepEscape = (event: KeyboardEvent) => {
  if (event.key === 'Escape') event.stopPropagation()
}
