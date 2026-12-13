import { BookPlus, FileSpreadsheet, Download, X } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { createBook, createBookBatch } from '@/api/books'
import { isApiError } from '@/api/ApiError'
import { bookKeys } from '@/hooks/book/queryKeys'
import { scanKeys } from '@/hooks/scan/queryKeys'
import { useShelves } from '@/hooks/scan/useShelves'
import { handleDialogCancel, handleDialogClose } from '@/pages/scan/scanReviewView'
import { BOOK_FIELDS, CSV_TEMPLATE, bookRequest, booksFromCsv } from './bookRegistration'
import './bookRegistration.css'

function registrationError(error: unknown) {
  if (isApiError(error)) return error.message
  if (isAxiosError(error)) {
    if (error.response?.status === 413) return '파일이 너무 큽니다. 여러 CSV 파일로 나눠 주세요.'
    return '등록 결과를 확인하지 못했습니다. 도서 검색에서 등록번호를 확인한 뒤 다시 시도해 주세요.'
  }
  return error instanceof Error ? error.message : '도서 등록에 실패했습니다.'
}

export default function BookRegistrationDialog({ onClose, initialShelfCode }: { onClose: () => void; initialShelfCode?: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const submitting = useRef(false)
  const [mode, setMode] = useState<'single' | 'csv'>('single')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const shelves = useShelves()
  const client = useQueryClient()

  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  const clearFeedback = () => { setNotice(''); setError('') }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current) return
    const form = event.currentTarget
    const data = new FormData(form)
    submitting.current = true
    setPending(true)
    clearFeedback()
    try {
      let count = 1
      if (mode === 'single') {
        await createBook(bookRequest(Object.fromEntries(data), shelves.data))
      } else {
        const file = data.get('csv')
        if (!(file instanceof File) || !file.size) throw new Error('도서 목록이 들어 있는 CSV 파일을 선택해 주세요.')
        let content: string
        try { content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()) }
        catch { throw new Error('파일을 UTF-8 CSV로 저장한 뒤 다시 선택해 주세요.') }
        count = await createBookBatch(await booksFromCsv(content, shelves.data))
      }
      form.reset()
      setNotice(`도서 ${count}권을 등록했습니다.`)
      void client.invalidateQueries({ queryKey: bookKeys.all() })
      void client.invalidateQueries({ queryKey: scanKeys.allShelves() })
    } catch (cause) {
      setError(registrationError(cause))
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  return (
    <dialog ref={dialog} className="book-register" aria-labelledby="book-register-title"
      onCancel={(event) => handleDialogCancel(event, submitting.current, onClose)}
      onClose={(event) => handleDialogClose(event.currentTarget, submitting.current, onClose)}>
      <header>
        <h2 id="book-register-title">새 도서 추가</h2>
        <button type="button" aria-label="닫기" onClick={onClose} disabled={pending}><X size={21} aria-hidden /></button>
      </header>
      <div className="book-register-modes" role="group" aria-label="등록 방식">
        {(['single', 'csv'] as const).map((option) => (
          <button type="button" key={option} aria-pressed={mode === option} disabled={pending}
            onClick={() => { setMode(option); clearFeedback() }}>
            {option === 'single' ? <BookPlus size={17} aria-hidden /> : <FileSpreadsheet size={17} aria-hidden />}
            {option === 'single' ? '한 권 등록' : 'CSV 일괄 등록'}
          </button>
        ))}
      </div>
      <form onSubmit={submit} onChange={clearFeedback}>
        <fieldset className="book-register-fields" hidden={mode !== 'single'} disabled={pending || mode !== 'single'}>
          {BOOK_FIELDS.map(({ key, label, required, max }) => (
            <label key={key}>{label}{!required && <small>선택</small>}
              <input name={key} required={required} maxLength={max} inputMode={key === 'isbn' || key === 'publishedYear' ? 'numeric' : 'text'} />
            </label>
          ))}
          <label>배치 서가<small>선택</small>
            <select key={shelves.data ? 'ready' : 'loading'} name="shelfCode" defaultValue={initialShelfCode ?? ''}>
              <option value="">서가 미지정</option>
              {shelves.data?.map((shelf) => (
                <option key={shelf.id} value={shelf.shelfCode}>
                  {[shelf.zone, shelf.floorNo != null && `${shelf.floorNo}층`, shelf.shelfCode].filter(Boolean).join(' · ')}
                </option>
              ))}
            </select>
          </label>
        </fieldset>
        <fieldset hidden={mode !== 'csv'} disabled={pending || mode !== 'csv'}>
          <p>등록번호, 도서명, 청구기호, 분류기호, 도서기호는 필수입니다. 한 줄에 한 권씩 입력해 UTF-8 CSV로 저장하세요.</p>
          <a className="book-register-template" href={`data:text/csv;charset=utf-8,${encodeURIComponent(CSV_TEMPLATE)}`} download="도서등록양식.csv"><Download size={16} aria-hidden />CSV 양식 다운로드</a>
          <label>CSV 파일<input type="file" name="csv" accept=".csv,text/csv" required /></label>
        </fieldset>
        {shelves.isError && <p>서가 목록을 불러오지 못했습니다. <button type="button" disabled={pending} onClick={() => void shelves.refetch()}>다시 시도</button></p>}
        {error && <p role="alert" className="book-register-error">{error}</p>}
        {notice && <p role="status" className="book-register-success">{notice}</p>}
        <button type="submit" className="st-btn st-btn--primary" disabled={pending}>
          {pending ? '등록 중…' : mode === 'single' ? '도서 등록' : '파일의 도서 등록'}
        </button>
      </form>
    </dialog>
  )
}
