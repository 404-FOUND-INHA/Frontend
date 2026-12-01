import { useCallback, useState } from 'react'
import { useAuthSessionKey } from '@/hooks/scan/authSession'
import type { ReviewResult } from '@/types/scan/review'
import type { ShelfBook } from '../detail/shelfDetailModel'
import { reviewDoneText } from '../review/reviewView'
import type { ReviewTarget } from '../review/ReviewSheet'

// 서가에서 고른 도서의 조치 시트 상태. 조치 중에 도서가 서가에서 사라지거나 상태가 바뀌어도 시트와 입력이 남도록
// 도서의 현재 값과 따로 둔다.

export type ActionMode = 'review' | 'misplaced'

export interface ActionForm extends ReviewTarget {
  mode: ActionMode
  /** 시트를 새로 시작할 때마다 다른 값 */
  generation: number
  /** 조치를 마친 도서의 카드에서 검토 수정·취소로 연 시트. 저장하기 전에는 닫지 않는다. */
  reopened?: boolean
}

/** 지금 받아 둔 검토 기록. 알 수 없으면 undefined */
export function currentReviewOf(book: ShelfBook | null): ReviewResult | null | undefined {
  return !book || book.status === 'UNCONFIRMED' ? undefined : book.review
}

/**
 * reviewSession은 검토 중인 회차인가이다. 조치하는 도중에 회차 상태가 바뀌면 시작한 시트는 남겨 결과를 알린다.
 * 조치를 마친 도서는 시트를 닫고 도서 카드에 기록을 보여 준다.
 */
export function useActionSheet(book: ShelfBook | null, reviewSession: boolean) {
  const authSession = useAuthSessionKey()
  const [stored, setForm] = useState<ActionForm | null>(null)
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState<{ text: string; authSession: string | null } | null>(null)
  const observation = book?.observation ?? null
  const current = currentReviewOf(book)
  const status = book?.status
  const resolved = Boolean(book?.resolution)

  const start = (
    mode: ActionMode,
    baseReview: ReviewResult | null,
    options: { observation: ActionForm['observation']; confirmCancel?: boolean; reopened?: boolean },
  ): ActionForm => ({
    mode,
    baseReview,
    formSession: authSession,
    generation: (stored?.generation ?? 0) + 1,
    ...options,
  })

  // 다른 도서를 골랐거나 로그인이 바뀌면 입력을 버리고 새로 시작한다. 오배치 조치 중에 도서가 오배치가 아니게 된
  // 것을 확인해도 새로 시작한다. 저장이 끝나 조치를 마친 도서가 되면 시트를 닫는다.
  let form = stored
  const outdated =
    form !== null &&
    (form.observation.observationId !== observation?.observationId ||
      form.formSession !== authSession ||
      (resolved && !form.reopened && !pending) ||
      (form.mode === 'misplaced' && !pending && status !== undefined && status !== 'UNCONFIRMED' && status !== 'MISPLACED'))
  if (outdated) form = null
  // 이동 조치로 끝나면 앞선 검토 저장 안내(판정: 오배치)는 지금 상태와 달라 지운다.
  if (outdated && resolved && stored?.mode === 'misplaced' && done) setDone(null)

  // 자동 분석이 정상인 도서는 조치할 것이 없다. 조치를 마친 도서는 검토 수정·취소를 시작했을 때만 다룬다.
  const target =
    observation &&
    observation.analysisStatus !== 'NORMAL' &&
    (resolved
      ? form !== null
      : reviewSession || stored?.observation.observationId === observation.observationId)
      ? observation
      : null
  if (!form && target && current !== undefined) {
    form = start(status === 'MISPLACED' ? 'misplaced' : 'review', current, { observation: target })
  }
  if (form !== stored) setForm(form)
  if (done && done.authSession !== authSession) setDone(null)

  const finish = useCallback(
    (result: ReviewResult | undefined) => {
      setDone({ text: reviewDoneText(result), authSession })
      setForm((previous) =>
        previous && {
          ...previous,
          mode: result?.finalStatus === 'MISPLACED' ? 'misplaced' : 'review',
          baseReview: result ?? null,
          confirmCancel: false,
          reopened: false,
          generation: previous.generation + 1,
        },
      )
    },
    [authSession],
  )

  return {
    /** 조치할 대상인가. 참인데 form이 없으면 검토 결과를 확인하지 못한 상태다. */
    active: target !== null,
    form,
    current,
    pending,
    setPending,
    notice: done?.authSession === authSession ? done.text : null,
    clearNotice: () => setDone(null),
    finish,
    /** 조치를 마친 도서의 검토 수정·취소를 시작한다. */
    reopen: (confirmCancel: boolean) => {
      if (observation && current !== undefined) {
        setDone(null)
        setForm(start('review', current, { observation, confirmCancel, reopened: true }))
      }
    },
    /** 지금의 검토 기록으로 새로 시작한다. */
    restart: (mode: ActionMode, confirmCancel = false) => {
      if (target && current !== undefined) {
        setForm(start(mode, current, { observation: target, confirmCancel, reopened: form?.reopened }))
      }
    },
  }
}
