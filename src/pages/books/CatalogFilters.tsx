import { X } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { BOOK_CATEGORIES } from '@/pages/settings/settingsView'
import { lifecycleLabels, loanLabels } from './bookText'
import { viewLabels } from './catalogFilterOptions'

const groups = [
  { key: 'view', label: '폐기 검토', options: viewLabels },
  { key: 'status', label: '도서 상태', options: lifecycleLabels },
  { key: 'loan', label: '대출 상태', options: loanLabels },
]
const empty = { status: '', view: '', loan: '', category: '', fromYear: '', toYear: '' }

export default function CatalogFilters({ params, onApply, onClose }: {
  params: URLSearchParams
  onApply: (changes: Record<string, string>) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.keys(empty).map((name) => [name, params.get(name) ?? ''])))
  const reversed = !!draft.fromYear && !!draft.toYear && Number(draft.fromYear) > Number(draft.toYear)
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  return (
    <dialog className="book-filters" ref={dialog} aria-labelledby="filter-title" onCancel={onClose}>
      <form onSubmit={(event) => {
        event.preventDefault()
        if (!reversed) onApply(draft)
      }}>
        <header>
          <h2 id="filter-title">상세 필터</h2>
          <button type="button" aria-label="닫기" onClick={onClose}><X size={21} aria-hidden /></button>
        </header>
        {groups.map(({ key, label, options }) => (
          <fieldset key={key}>
            <legend>{label}</legend>
            <div className="catalog-status">
              {Object.entries({ '': '전체', ...options }).map(([value, name]) => (
                <button key={value} type="button" aria-pressed={draft[key] === value}
                  onClick={() => setDraft({ ...draft, [key]: value })}>{name}</button>
              ))}
            </div>
          </fieldset>
        ))}
        <label>주제 분류
          <select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}>
            <option value="">전체 분류</option>
            {BOOK_CATEGORIES.map(({ code, name }) => <option key={code} value={code[0]}>{code} {name}</option>)}
          </select>
        </label>
        <fieldset>
          <legend>발행연도</legend>
          <div className="bf-years">
            {['fromYear', 'toYear'].map((key, i) => (
              <input key={key} type="number" inputMode="numeric" min="1" max="9999" placeholder={i ? '종료 연도' : '시작 연도'}
                aria-label={i ? '종료 연도' : '시작 연도'} value={draft[key]}
                onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />
            ))}
          </div>
          {reversed && <p role="alert">종료 연도는 시작 연도와 같거나 더 커야 합니다.</p>}
        </fieldset>
        <footer>
          <button type="button" onClick={() => setDraft(empty)}>초기화</button>
          <button type="submit" disabled={reversed}>적용</button>
        </footer>
      </form>
    </dialog>
  )
}
