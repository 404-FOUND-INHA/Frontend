import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { searchBooks } from '@/api/books'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import './books.css'

export default function BookSearchDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const term = text.trim()
  const { value: keyword } = useDebouncedValue(term, term, 250)

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    input.current?.focus()
    return () => element.close()
  }, [])

  return (
    <dialog ref={dialog} className="book-search" aria-labelledby="book-search-title" onCancel={onClose}>
      <header>
        <h2 id="book-search-title">도서 검색</h2>
        <button type="button" onClick={onClose}>닫기</button>
      </header>
      <input
        ref={input}
        type="text"
        role="searchbox"
        aria-label="전체 서가 도서 검색"
        placeholder="제목, 저자, ISBN 등으로 검색"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {!term ? <p>전체 서가에서 찾을 검색어를 입력하세요.</p>
        : term !== keyword ? <p role="status">검색 중…</p>
        : <SearchResults key={keyword} keyword={keyword} onClose={onClose} />}
    </dialog>
  )
}

function SearchResults({ keyword, onClose }: { keyword: string; onClose: () => void }) {
  const [page, setPage] = useState(0)
  const [params] = useSearchParams()
  const view = params.get('view') === 'pixel' ? '&view=pixel' : ''
  const query = useQuery({
    queryKey: ['books', 'search', keyword, page],
    queryFn: ({ signal }) => searchBooks(keyword, page, signal),
  })
  if (query.isError) return (
    <div role="alert">
      <p>검색 결과를 불러오지 못했습니다.</p>
      <button type="button" onClick={() => void query.refetch()}>다시 시도</button>
    </div>
  )
  if (!query.data) return <p role="status">검색 중…</p>
  const { content, totalPages, totalElements } = query.data
  return (
    <>
      <p role="status">{totalElements ? `검색 결과 ${totalElements}권` : '검색 결과가 없습니다.'}</p>
      <ul>
        {content.map((book) => {
          const shelf = book.currentShelf
          const label = (
            <>
              <strong>{book.title}</strong>
              <span>{[book.author, shelf?.shelfCode ?? '서가 미지정', book.registrationNo].filter(Boolean).join(' · ')}</span>
            </>
          )
          return (
            <li key={book.id}>
              {shelf ? <Link to={`/shelf?shelfId=${shelf.id}${view}`} onClick={onClose}>{label}</Link>
                : <div className="book-search-unassigned">{label}</div>}
            </li>
          )
        })}
      </ul>
      {totalPages > 1 && (
        <nav aria-label="검색 결과 페이지">
          <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>이전</button>
          <span>{page + 1} / {totalPages}</span>
          <button type="button" disabled={page + 1 >= totalPages} onClick={() => setPage(page + 1)}>다음</button>
        </nav>
      )}
    </>
  )
}
