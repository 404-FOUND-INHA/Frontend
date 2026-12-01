import { useLayoutEffect, useRef } from 'react'
import { ChevronDownIcon } from '@/components/common/icons'
import { STATUS_REASON_LABEL } from '@/pages/scan/scanAnalysisView'
import type { UnshownObservation } from '../detail/shelfDetailModel'
import { recognizedFields } from '../detail/shelfDetailText'
import { ReviewAccessNotice, ReviewRecord } from './ReviewParts'
import { FINAL_STATUS_LABEL, type ReviewIntent } from './reviewView'
import type { ReviewAccessState } from './useReviewAccess'
import './review.css'

interface UnshownListProps {
  observations: UnshownObservation[]
  open: boolean
  onToggle: () => void
  state: ReviewAccessState
  onReview: (observation: UnshownObservation, intent: Extract<ReviewIntent, 'edit' | 'cancel'>) => void
}

/**
 * 식별 불가·제외로 검토한 이 서가의 관측. 서가 그림에는 놓지 않고 아래 목록에 둔다. 검토 중인 회차에서만 수정·취소할 수
 * 있고 그 밖의 회차에서는 읽기 전용이다.
 */
export default function UnshownList({ observations, open, onToggle, state, onReview }: UnshownListProps) {
  const ref = useRef<HTMLElement>(null)
  const wasOpen = useRef(open)
  // 펼친 목록은 화면 아래에 생기므로 보이는 곳까지 본문을 옮기고, 접으면 본문의 맨 위로 돌아간다.
  useLayoutEffect(() => {
    if (wasOpen.current === open) return
    wasOpen.current = open
    if (open) ref.current?.scrollIntoView({ block: 'nearest' })
    else ref.current?.closest('.pg-scroll')?.scrollTo({ top: 0 })
  }, [open])

  return (
    <section ref={ref} className="shelf-unlocated review-unshown" aria-labelledby="review-unshown-title">
      <div className="review-unshown-head">
        <h3 id="review-unshown-title">식별 불가·제외 {observations.length}건</h3>
        <button
          type="button"
          className="shelf-unlocated-toggle"
          aria-expanded={open}
          aria-controls="review-unshown-items"
          onClick={onToggle}
        >
          {open ? '목록 접기' : '목록 보기'}
          <span className={open ? 'shelf-flip' : 'shelf-unlocated-arrow'}>
            <ChevronDownIcon size={16} />
          </span>
        </button>
      </div>
      {open && <ReviewAccessNotice state={state} />}
      <ul id="review-unshown-items" hidden={!open}>
        {observations.map((item) => {
          const { observationId, observation, review } = item
          const name = `관측 순서 ${observation.detectedOrder}번째`
          return (
            <li key={observationId}>
              <div className="shelf-sheet-summary">
                <span className="shelf-pill">{FINAL_STATUS_LABEL[review.finalStatus]}</span>
                <span className="shelf-order">{name}</span>
              </div>
              <dl className="review-record">
                {[
                  ...(observation.statusReason
                    ? [{ label: '검토 사유', value: STATUS_REASON_LABEL[observation.statusReason] }]
                    : []),
                  ...recognizedFields(observation),
                ].map((field) => (
                  <div key={field.label}>
                    <dt>{field.label}</dt>
                    <dd>{field.value}</dd>
                  </div>
                ))}
              </dl>
              <ReviewRecord review={review} />
              {state.access === 'editable' && (
                <div className="scan-dialog-actions review-item-actions">
                  <button
                    type="button"
                    className="scan-dialog-btn review-btn--outline"
                    aria-label={`${name} 검토 수정`}
                    onClick={() => onReview(item, 'edit')}
                  >
                    수정
                  </button>
                  <button
                    type="button"
                    className="scan-dialog-btn scan-dialog-btn--cancel"
                    aria-label={`${name} 검토 취소`}
                    onClick={() => onReview(item, 'cancel')}
                  >
                    검토 취소
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
