import { skipToken, useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import type { BookDetail } from '@/types/book'
import Page from '@/components/common/Page'
import { getBook } from '@/api/books'
import { isApiError } from '@/api/ApiError'
import { useBack } from '@/pages/me/useBack'
import { parseSessionId } from '@/pages/scan/scanDetailView'
import { shelfPaths } from './shelfPaths'
import './books.css'

const loanLabel = { AVAILABLE: '대출 가능', ON_LOAN: '대출 중', RESERVED: '예약', LOST: '분실' }

export default function BookDetailPage() {
  const id = parseSessionId(useParams().bookId)
  const back = useBack('/shelf')
  const query = useQuery({
    queryKey: ['books', 'detail', id],
    queryFn: id === null ? skipToken : ({ signal }) => getBook(id, signal),
  })
  let content
  if (id === null || (isApiError(query.error) && query.error.status === 404)) {
    content = <p role="status">도서를 찾을 수 없습니다.</p>
  } else if (query.isError) {
    content = (
      <div role="alert">
        <p>도서 정보를 불러오지 못했습니다.</p>
        <button type="button" onClick={() => void query.refetch()}>다시 시도</button>
      </div>
    )
  } else if (query.data) {
    content = <BookInformation book={query.data} />
  } else {
    content = <p role="status">도서 정보를 불러오는 중…</p>
  }

  return (
    <Page title="도서 상세" onBack={back}>
      <section className="book-detail">{content}</section>
    </Page>
  )
}

function BookInformation({ book }: { book: BookDetail }) {
  return (
    <>
      <h2>{book.title}</h2>
      <dl>
        <dt>현재 서가</dt>
        <dd>{book.currentShelf
          ? <Link to={shelfPaths.detail(book.currentShelf.id)}>{book.currentShelf.shelfCode}</Link>
          : '서가 미지정'}</dd>
        <dt>배정 서가</dt><dd>{book.expectedShelf?.shelfCode ?? '서가 미지정'}</dd>
        <dt>청구기호</dt><dd>{book.callNumberRaw ?? '미등록'}</dd>
        <dt>등록번호</dt><dd>{book.registrationNo}</dd>
        <dt>대출 상태</dt><dd>{loanLabel[book.loanStatus]}</dd>
        <dt>저자</dt><dd>{book.author ?? '미등록'}</dd>
        <dt>출판사</dt><dd>{book.publisher ?? '미등록'}</dd>
        <dt>발행연도</dt><dd>{book.publishedYear ?? '미등록'}</dd>
        <dt>ISBN</dt><dd>{book.isbn ?? '미등록'}</dd>
      </dl>
    </>
  )
}
