import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { isApiError } from '@/api/ApiError'
import { useBook } from '@/hooks/book/useBooks'
import { scanKeys } from '@/hooks/scan/queryKeys'
import {
  assertReviewUnchanged,
  REVIEW_ABANDONED_CODE,
  REVIEW_STALE_CODE,
  reviewBlocked,
  reviewKey,
} from '@/hooks/scan/reviewPrecheck'
import { useDeleteReview, useSaveReview } from '@/hooks/scan/useReviewMutations'
import ScanPermissionNotice from '@/pages/scan/ScanPermissionNotice'
import type { ObservationItem } from '@/types/scan/analysis'
import type { ReviewResult } from '@/types/scan/review'
import ActionSheet, { ActionRows, MemoField, type StatusTone } from '../actions/ActionSheet'
import type { StepProps } from '../detail/ShelfSheets'
import BookPicker from './BookPicker'
import { ReviewAccessNotice, ReviewRecord } from './ReviewParts'
import {
  OUTCOME_UNKNOWN_TEXT,
  PENDING_LOCATION_TEXT,
  PREVIEW_TEXT,
  previewJudgement,
  REVIEW_CHANGED_TEXT,
  reviewErrorText,
  specialStates,
  stateKeyOf,
} from './reviewView'
import type { ReviewAccessState } from './useReviewAccess'
import VisionInfo from './VisionInfo'
import '@/pages/scan/scanResults.css'
import './review.css'

/** 조치를 시작한 시점의 대상. 시트가 열려 있는 동안 바뀌지 않는다. */
export interface ReviewTarget {
  observation: ObservationItem
  /** 시작할 때의 검토 기록 */
  baseReview: ReviewResult | null
  /** 시작한 로그인. 이 로그인의 요청으로만 보낸다. */
  formSession: string | null
  /** 검토 취소 확인부터 보인다. */
  confirmCancel?: boolean
}

interface ReviewSheetProps extends StepProps {
  sessionId: number
  shelfId: number
  shelfCode: string
  target: ReviewTarget
  /** 지금 받아 둔 검토 기록. 알 수 없으면 undefined */
  currentReview: ReviewResult | null | undefined
  status: { text: string; tone: StatusTone }
  access: ReviewAccessState
  notice?: string | null
  /** 오배치 도서면 오배치 조치로 돌아간다. */
  onBackToMisplaced?: () => void
  onClose: () => void
  /** 최신 검토 기록으로 입력을 새로 시작한다. */
  onReload: () => void
  /** 성공했다. 검토를 취소했으면 result가 없다. */
  onDone: (result: ReviewResult | undefined) => void
  /** 저장·취소 중에는 다른 도서로 옮기지 못하게 알린다. */
  onPendingChange: (pending: boolean) => void
}

/**
 * 사서 검토의 등록·수정·취소 시트. MVP는 사서가 서가에서 도서를 직접 확인한다고 보고 도서 식별 확정만 한다.
 * 이전에 식별 불가·제외로 남긴 기록은 도서를 골라 확정하거나 취소할 수 있다. 저장은 덮어쓰기라 기존 도서와 메모를
 * 채워 두고, 보내기 직전에 서버의 검토 기록이 시작할 때와 같은지 확인한다. 식별 확정을 누르기 전에는 아무것도
 * 저장하지 않는다.
 *
 * 도서를 고르면 정상 배치 서가로 예상 판정을 보여 준다. 최종 판정은 저장 응답이며, 오배치면 같은 시트가 오배치
 * 조치(MisplacedSheet)로 이어진다. 식별을 저장하는 것만으로 이동 조치를 하지 않는다.
 */
export default function ReviewSheet({
  sessionId,
  shelfId,
  shelfCode,
  target,
  currentReview,
  status,
  access,
  notice,
  onBackToMisplaced,
  onClose,
  onReload,
  onDone,
  onPendingChange,
  ...step
}: ReviewSheetProps) {
  const { observation, baseReview } = target
  const save = useSaveReview(sessionId, observation.observationId, target.formSession)
  const remove = useDeleteReview(sessionId, observation.observationId, target.formSession)
  const [bookId, setBookId] = useState<number | null>(baseReview?.finalBook?.bookId ?? null)
  const [picking, setPicking] = useState(false)
  const [memo, setMemo] = useState(baseReview?.comment ?? '')
  /** 특수 상태를 확인한 도서와 상태(stateKeyOf). 확인하지 않았으면 null */
  const [acknowledged, setAcknowledged] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState(target.confirmCancel === true && baseReview !== null)
  const [text, setText] = useState('')
  const [keyword, setKeyword] = useState('')
  const book = useBook(bookId ?? Number.NaN)
  const pending = save.isPending || remove.isPending
  const succeeded = save.isSuccess || remove.isSuccess
  const unknown = save.outcomeUnknown || remove.outcomeUnknown
  const error = save.error ?? remove.error
  const changed =
    !pending &&
    !succeeded &&
    currentReview !== undefined &&
    reviewKey(currentReview) !== reviewKey(baseReview)
  // 보내기 직전의 확인에서 바뀐 것을 알았으면, 받아 둔 값과 관계없이 이 입력으로는 다시 보내지 않는다.
  const outdated = changed || (isApiError(error) && error.code === REVIEW_STALE_CODE)
  const ready = !pending && !succeeded && !unknown && !outdated && !save.changing && access.access === 'editable'
  // 권한이 없거나 확인하지 못하면 입력을 보이지 않는다. 입력한 값은 시트가 계속 갖고 있는다.
  const showForm = !['denied', 'checking', 'permissionFailed', 'closed'].includes(access.access)

  const comment = memo.trim() || null
  const states = book.data ? specialStates(book.data) : []
  const bookReady = book.data !== undefined && !book.isError && !book.isFetching
  const stateKey = book.data ? stateKeyOf(book.data.id, states) : null
  // 도서나 상태가 달라지면 앞선 확인은 버린다. 같은 상태를 다시 받은 것은 그대로 둔다.
  if (acknowledged !== null && stateKey !== null && acknowledged !== stateKey) setAcknowledged(null)
  const confirmed = stateKey !== null && acknowledged === stateKey
  const dirty =
    baseReview === null || bookId !== (baseReview.finalBook?.bookId ?? null) || comment !== baseReview.comment
  const bookChosen = !picking && bookId !== null && bookReady && (states.length === 0 || confirmed)
  // 저장하기 전의 예상 판정. 최종 판정은 검토 저장의 응답이다.
  const selectedBook = !picking && bookId !== null && bookReady ? book.data : undefined
  const preview = selectedBook ? previewJudgement(selectedBook, shelfId) : null

  const queryClient = useQueryClient()
  const reviewsFetching = useIsFetching({ queryKey: scanKeys.sessionReviews(sessionId) }) > 0

  // 시트가 사라졌으면(화면 이동, 로그인 변경 등) 확인 중이던 요청을 보내지 않는다.
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  /** 저장·취소를 보내기 직전의 확인: 서버의 검토 기록이 시작할 때와 같고, 이 시트가 아직 있다. */
  const precondition = async () => {
    await assertReviewUnchanged(sessionId, shelfId, observation.observationId, baseReview)
    if (!alive.current) throw reviewBlocked(REVIEW_ABANDONED_CODE)
  }

  useEffect(() => {
    onPendingChange(pending)
    return () => onPendingChange(false)
  }, [pending, onPendingChange])

  useEffect(() => {
    if (save.isSuccess) onDone(save.data)
    else if (remove.isSuccess) onDone(undefined)
  }, [save.isSuccess, save.data, remove.isSuccess, onDone])

  const saveReview = () => save.run({ action: 'IDENTIFY_BOOK', finalBookId: bookId, comment }, precondition)
  const cancelReview = () => remove.run(precondition)
  const choose = (id: number) => {
    setBookId(id)
    setAcknowledged(null)
    setPicking(false)
    save.reset()
  }

  const review = currentReview ?? baseReview

  const badge: ReviewSheetProps['status'] =
    showForm && !cancelling && preview
      ? preview === 'MISPLACED'
        ? { text: '오배치', tone: 'misplaced' }
        : { text: '정상', tone: 'normal' }
      : status

  if (unknown) {
    return (
      <ActionSheet
        status={status}
        onClose={onClose}
        {...step}
        footer={
          <div className="action-buttons">
            <button type="button" className="scan-dialog-btn scan-dialog-btn--cancel" onClick={onClose}>
              닫고 확인
            </button>
          </div>
        }
      >
        <p className="review-error" role="alert">
          {OUTCOME_UNKNOWN_TEXT}
        </p>
        <h4 className="action-heading">현재 검토 결과</h4>
        {/* 결과를 알 수 없게 되면 받아 둔 검토 결과를 지우므로, 값이 있으면 그 뒤에 다시 받은 것이다. */}
        {currentReview ? (
          <ReviewRecord review={currentReview} />
        ) : currentReview === null ? (
          <p className="review-hint">검토 기록이 없습니다. (검토 필요)</p>
        ) : reviewsFetching ? (
          <p className="review-hint" role="status">
            현재 검토 결과를 확인하는 중입니다.
          </p>
        ) : (
          <ScanPermissionNotice
            busy={false}
            message="현재 검토 결과를 확인하지 못했습니다."
            onRetry={() =>
              void queryClient.refetchQueries({ queryKey: scanKeys.sessionReviews(sessionId), type: 'active' })
            }
          />
        )}
      </ActionSheet>
    )
  }

  const footer = (
    <>
      {error && !pending && (
        <p className="review-error" role="alert">
          {reviewErrorText(error)}
        </p>
      )}
      {changed && !error && (
        <p className="review-error" role="alert">
          {REVIEW_CHANGED_TEXT}
        </p>
      )}
      {outdated && currentReview !== undefined && (
        <button type="button" className="scan-detail-btn action-sub" onClick={onReload}>
          최신 결과 다시 불러오기
        </button>
      )}
      {!pending && !outdated && <ReviewAccessNotice state={access} />}
      {access.access === 'closed' && !error && (
        <p className="review-hint">검토 중인 회차가 아니어서 조치할 수 없습니다.</p>
      )}
      {showForm && cancelling && (
        <>
          <p className="review-question">검토를 취소하면 검토 기록과 메모가 삭제되고 다시 검토 필요 상태가 됩니다.</p>
          <div className="action-buttons">
            <button
              type="button"
              className="scan-dialog-btn scan-dialog-btn--cancel"
              disabled={pending}
              onClick={() => {
                remove.reset()
                setCancelling(false)
              }}
            >
              돌아가기
            </button>
            <button type="button" className="scan-dialog-btn scan-dialog-btn--danger action-save" disabled={!ready} onClick={cancelReview}>
              {pending ? '취소하는 중…' : '검토 취소 확인'}
            </button>
          </div>
        </>
      )}
      {showForm && !cancelling && (
        <div className="action-buttons">
          {baseReview && (
            <button
              type="button"
              className="scan-dialog-btn scan-dialog-btn--cancel"
              disabled={pending}
              onClick={() => {
                save.reset()
                setCancelling(true)
              }}
            >
              검토 취소
            </button>
          )}
          <button
            type="button"
            className="scan-dialog-btn scan-dialog-btn--confirm action-save"
            disabled={!ready || !dirty || !bookChosen}
            onClick={saveReview}
          >
            {pending ? '저장 중…' : '도서 식별 확정'}
          </button>
        </div>
      )}
    </>
  )

  return (
    <ActionSheet status={badge} notice={notice} onClose={onClose} footer={footer} {...step}>
      {onBackToMisplaced && (
        <button type="button" className="scan-detail-btn action-sub" disabled={pending} onClick={onBackToMisplaced}>
          ← 오배치 조치로 돌아가기
        </button>
      )}
      <VisionInfo sessionId={sessionId} shelfCode={shelfCode} observation={observation} />
      {review && (
        <section className="action-box" aria-label="저장한 검토">
          <div className="action-box-head">
            <h4>검토 기록</h4>
          </div>
          <ReviewRecord review={review} />
        </section>
      )}

      {showForm && !cancelling && (
        <>
          {bookId === null || picking ? (
            <>
              <BookPicker
                sessionId={sessionId}
                observation={observation}
                text={text}
                keyword={keyword}
                disabled={pending}
                onTextChange={setText}
                onSearch={setKeyword}
                onSelect={choose}
              />
              {bookId !== null && (
                <button type="button" className="scan-detail-btn action-sub" onClick={() => setPicking(false)}>
                  선택한 도서 유지
                </button>
              )}
            </>
          ) : (
            <section className="review-selected" aria-label="선택한 도서">
              <div className="review-selected-head">
                <h4 className="action-heading">선택한 도서</h4>
                <button type="button" className="scan-detail-btn" disabled={pending} onClick={() => setPicking(true)}>
                  다른 도서 선택
                </button>
              </div>
              {book.data ? (
                <div className="action-box">
                  <div className="action-book">
                    <div className="action-book-head">
                      <h4>{book.data.title}</h4>
                      <p>{book.data.callNumberRaw ?? '청구기호 미등록'}</p>
                    </div>
                  </div>
                  <ActionRows
                    rows={[
                      { label: '등록번호', value: book.data.registrationNo },
                      { label: '저자', value: book.data.author ?? '정보 없음' },
                      { label: '발견 서가', value: `${shelfCode} 서가` },
                      {
                        label: '정상 배치 서가',
                        value: book.data.expectedShelf ? `${book.data.expectedShelf.shelfCode} 서가` : '미지정',
                        highlight: true,
                      },
                    ]}
                  />
                </div>
              ) : (
                !book.isError && (
                  <p className="review-placeholder" role="status">
                    도서 정보를 불러오는 중…
                  </p>
                )
              )}
              {book.isError && (
                <div className="scan-detail-notice" role="alert">
                  <span>도서 상태를 확인하지 못해 저장할 수 없습니다.</span>
                  <button type="button" className="scan-detail-btn" disabled={book.isFetching} onClick={() => void book.refetch()}>
                    다시 시도
                  </button>
                </div>
              )}
              {states.length > 0 && (
                <div className="review-warning">
                  <p>
                    특수 상태 도서입니다: <strong>{states.join(', ')}</strong>
                  </p>
                  <label>
                    <input
                      type="checkbox"
                      checked={confirmed}
                      disabled={pending || !bookReady}
                      onChange={(event) => setAcknowledged(event.target.checked ? stateKey : null)}
                    />
                    도서 상태를 확인했으며 이 도서로 확정합니다.
                  </label>
                </div>
              )}
            </section>
          )}
          {selectedBook && (
            <p className="review-hint" role="status">
              {PREVIEW_TEXT[preview ?? 'unknown']}
            </p>
          )}
          <MemoField value={memo} disabled={pending} onChange={setMemo} />
          <p className="review-hint">{PENDING_LOCATION_TEXT}</p>
        </>
      )}
    </ActionSheet>
  )
}
