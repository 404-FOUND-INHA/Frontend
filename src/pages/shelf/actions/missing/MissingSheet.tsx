import { useEffect, useId, useState } from 'react'
import { useAuthSessionKey } from '@/hooks/scan/authSession'
import { useScanPermission } from '@/hooks/scan/useScanPermission'
import { assertMissingUnchanged } from '@/hooks/scan/missingPrecheck'
import { useRecordMissingReview } from '@/hooks/scan/useRecordMissingReview'
import { MISSING_STATUS_LABEL } from '@/pages/scan/scanResultsView'
import type { MissingCandidateResponse } from '@/types/scan/missingCandidate'
import type { ExpectedPosition } from '../../detail/missingPosition'
import type { StepProps } from '../../detail/ShelfSheets'
import { expectedPositionText } from '../../detail/shelfDetailText'
import { CLOSED_STATUSES } from '../../shelfMapModel'
import ActionSheet, { ActionRows, MemoField } from '../ActionSheet'
import RecordBox from '../RecordBox'
import {
  MISSING_CHOICE,
  MISSING_EFFECT_TEXT,
  MISSING_LIBRARIAN_ONLY_TEXT,
  MISSING_MEMO_MAX_LENGTH,
  missingFailureText,
  missingRecordNote,
} from './missingText'

interface MissingSheetProps extends StepProps {
  sessionId: number
  candidate: MissingCandidateResponse
  /** 청구기호로 추정한 자리. 추정하지 못하면 null */
  position: ExpectedPosition | null
  onClose: () => void
  onPendingChange: (pending: boolean) => void
}

/** 소재불명 도서의 정보, 예상 위치와 조치. 조치를 마친 후보는 기록을 보여 준다. */
export default function MissingSheet({
  sessionId,
  candidate,
  position,
  onClose,
  onPendingChange,
  ...step
}: MissingSheetProps) {
  const { candidateId, book, status } = candidate
  const closed = CLOSED_STATUSES.has(status)
  const formSession = useAuthSessionKey()
  // 「찾음」은 도서의 서가와 상태를 바꾸므로 사서만 저장한다.
  const canSave = useScanPermission().permission === 'allowed'
  const save = useRecordMissingReview(sessionId, candidateId, formSession)
  /** 입력을 시작할 때의 후보. 그사이 기록이 바뀌면 보내지 않는다. */
  const [base, setBase] = useState(candidate)
  const [chosen, setChosen] = useState(false)
  const [memo, setMemo] = useState('')
  const descriptionId = useId()
  const saving = save.changing || save.isPending
  const changed = !saving && !closed && (base.status !== status || base.reviewedAt !== candidate.reviewedAt)

  useEffect(() => {
    onPendingChange(saving)
    return () => onPendingChange(false)
  }, [saving, onPendingChange])

  const edit = () => {
    if (save.isError) save.reset()
  }
  const submit = () =>
    save.run({ status: 'FOUND', note: memo.trim() || null }, () => assertMissingUnchanged(sessionId, base))

  return (
    <ActionSheet
      status={closed ? { text: MISSING_STATUS_LABEL[status], tone: 'neutral' } : { text: '소재불명', tone: 'missing' }}
      onClose={onClose}
      {...step}
      footer={
        closed ? undefined : (
          <>
            {save.isError && !saving && (
              <p className="review-error" role="alert">
                {missingFailureText(save.error)}
              </p>
            )}
            {changed && (
              <div className="review-hint" role="status">
                <p>확인 결과가 바뀌었습니다.</p>
                <button
                  type="button"
                  className="scan-detail-btn"
                  onClick={() => {
                    save.reset()
                    setBase(candidate)
                  }}
                >
                  바뀐 내용으로 다시 시작
                </button>
              </div>
            )}
            <div className="action-buttons">
              <button
                type="button"
                className="scan-dialog-btn scan-dialog-btn--confirm action-save"
                disabled={!chosen || saving || changed || !canSave}
                onClick={submit}
              >
                {saving ? '저장 중…' : '조치 완료'}
              </button>
            </div>
          </>
        )
      }
    >
      <div className="action-book">
        <div className="action-book-head">
          <h4>{book.title}</h4>
          <p>{book.callNumber}</p>
        </div>
        <p>등록번호: {book.registrationNo}</p>
      </div>

      <section className="action-box" aria-label="배치 정보">
        <div className="action-box-head">
          <h4>배치 정보</h4>
        </div>
        <ActionRows
          rows={[
            {
              label: '정상 배치 서가',
              value: candidate.expectedShelfCode ? `${candidate.expectedShelfCode} 서가` : '확인 불가',
              highlight: Boolean(candidate.expectedShelfCode),
            },
            ...(closed
              ? []
              : [
                  {
                    label: '예상 위치',
                    value: position
                      ? `${expectedPositionText(position)} (청구기호 기준 추정)`
                      : '서가 내 위치를 확인할 수 없습니다.',
                  },
                ]),
            { label: '도서의 현재 서가', value: book.currentShelfCode ? `${book.currentShelfCode} 서가` : '확인 불가' },
            { label: '연속 미발견', value: `${candidate.consecutiveMissingCount}회` },
            { label: '확인 상태', value: MISSING_STATUS_LABEL[status] },
          ]}
        />
      </section>

      {candidate.reviewedAt && (
        <RecordBox
          title={closed ? '조치 기록' : '이전 확인 기록'}
          result={status === 'FOUND' ? `${MISSING_CHOICE.label} (찾음)` : MISSING_STATUS_LABEL[status]}
          actorId={candidate.reviewedBy}
          actorName={candidate.reviewedByName}
          at={candidate.reviewedAt}
          memo={candidate.note}
          note={missingRecordNote(status, book, candidate.expectedShelfId, candidate.expectedShelfCode)}
        />
      )}

      {!closed && (
        <>
          <fieldset className="action-choices" disabled={saving || !canSave}>
            <legend>조치 결과</legend>
            <label>
              <input
                type="radio"
                checked={chosen}
                aria-describedby={descriptionId}
                onChange={() => {
                  edit()
                  setChosen(true)
                }}
              />
              {MISSING_CHOICE.label}
            </label>
            <p id={descriptionId}>{MISSING_CHOICE.description}</p>
          </fieldset>
          <MemoField
            value={memo}
            maxLength={MISSING_MEMO_MAX_LENGTH}
            disabled={saving}
            onChange={(next) => {
              edit()
              setMemo(next)
            }}
          />
          <p className="review-hint">{canSave ? MISSING_EFFECT_TEXT : MISSING_LIBRARIAN_ONLY_TEXT}</p>
        </>
      )}
    </ActionSheet>
  )
}
