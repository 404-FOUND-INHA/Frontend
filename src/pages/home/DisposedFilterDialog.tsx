import { useState } from 'react'
import BookFilterDialog from '@/pages/books/BookFilterDialog'
import { EMPTY_DISPOSED_FILTERS, MEMO_OPTIONS, type DisposedFilters, type disposedOptions } from './disposedView'

interface Props {
  filters: DisposedFilters
  options: ReturnType<typeof disposedOptions>
  onApply: (filters: DisposedFilters) => void
  onClose: () => void
}

export default function DisposedFilterDialog({ filters, options, onApply, onClose }: Props) {
  const [draft, setDraft] = useState(filters)
  const datesReversed = !!draft.from && !!draft.to && draft.from > draft.to
  const scoresReversed = !!draft.minScore && !!draft.maxScore && Number(draft.minScore) > Number(draft.maxScore)
  return (
    <BookFilterDialog invalid={datesReversed || scoresReversed} onApply={() => onApply(draft)}
      onReset={() => setDraft(EMPTY_DISPOSED_FILTERS)} onClose={onClose}>
      <label>현재 서가
        <select value={draft.shelf} onChange={e => setDraft({ ...draft, shelf: e.target.value })}>
          <option value="">전체 서가</option>
          {draft.shelf && !options.shelves.has(draft.shelf) && <option value={draft.shelf}>해당 서가 기록 없음</option>}
          {[...options.shelves].map(([id, code]) => <option key={id} value={id}>{code}</option>)}
        </select>
      </label>
      <label>점검 회차
        <select value={draft.session} onChange={e => setDraft({ ...draft, session: e.target.value })}>
          <option value="">전체 회차</option>
          {draft.session && !options.sessions.has(draft.session) && <option value={draft.session}>해당 회차 기록 없음</option>}
          {[...options.sessions].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <fieldset>
        <legend>폐기 확정일</legend>
        <div className="disposed-range">
          <input aria-label="확정 시작일" type="date" value={draft.from}
            onChange={e => setDraft({ ...draft, from: e.target.value })} />
          <span aria-hidden>~</span>
          <input aria-label="확정 종료일" type="date" value={draft.to}
            onChange={e => setDraft({ ...draft, to: e.target.value })} />
        </div>
        {datesReversed && <p role="alert">종료일은 시작일과 같거나 이후여야 합니다.</p>}
      </fieldset>
      <fieldset>
        <legend>폐기 점수 (0~100점)</legend>
        <div className="disposed-range">
          <input type="number" inputMode="decimal" min="0" max="100" step="0.01" aria-label="최저 점수"
            placeholder="최저 점수" value={draft.minScore} onChange={e => setDraft({ ...draft, minScore: e.target.value })} />
          <span aria-hidden>~</span>
          <input type="number" inputMode="decimal" min="0" max="100" step="0.01" aria-label="최고 점수"
            placeholder="최고 점수" value={draft.maxScore} onChange={e => setDraft({ ...draft, maxScore: e.target.value })} />
        </div>
        {scoresReversed && <p role="alert">최고 점수는 최저 점수보다 낮을 수 없습니다.</p>}
      </fieldset>
      <fieldset>
        <legend>검토 메모</legend>
        <div className="catalog-status">
          {Object.entries(MEMO_OPTIONS).map(([value, name]) => (
            <button key={value} type="button" aria-pressed={draft.memo === value}
              onClick={() => setDraft({ ...draft, memo: value })}>{name}</button>
          ))}
        </div>
      </fieldset>
    </BookFilterDialog>
  )
}
