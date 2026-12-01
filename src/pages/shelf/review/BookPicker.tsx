import type { FormEvent } from 'react'
import { SearchIcon } from '@/components/common/icons'
import { useBookSearch } from '@/hooks/book/useBooks'
import { useObservationDetail } from '@/hooks/scan/useObservationDetail'
import { uniqueBy } from '@/hooks/scan/uniqueBy'
import { CANDIDATE_REASON_LABEL } from '@/pages/scan/scanAnalysisView'
import type { MatchedBook, ObservationItem } from '@/types/scan/analysis'
import { keepEscape } from '../actions/keepEscape'
import { specialStates } from './reviewView'
import './review.css'

// 조치 시트 안의 수동 식별: 자동 매칭·후보와 도서 검색. 도서를 고르는 데 필요한 최소한만 보여 준다.

interface BookOptionProps {
  title: string
  lines: string[]
  states: string[]
  disabled?: boolean
  onSelect: () => void
}

function BookOption({ title, lines, states, disabled, onSelect }: BookOptionProps) {
  return (
    <li>
      <button type="button" className="review-book" disabled={disabled} onClick={onSelect}>
        <strong>{title}</strong>
        {lines.map((line) => (
          <span key={line}>{line}</span>
        ))}
        {states.length > 0 && (
          <span className="review-badges">
            {states.map((state) => (
              <em key={state}>{state}</em>
            ))}
          </span>
        )}
      </button>
    </li>
  )
}

function matchedLines(book: MatchedBook, note: string): string[] {
  return [
    note,
    `청구기호 ${book.callNumber} · 등록번호 ${book.registrationNo}`,
    `정상 배치 서가 ${book.expectedShelfCode ?? '미지정'}`,
  ]
}

interface BookPickerProps {
  sessionId: number
  observation: ObservationItem
  /** 입력 중인 검색어와 검색한 검색어. 도서를 고른 뒤 돌아와도 이어 가도록 시트가 갖고 있는다. */
  text: string
  keyword: string
  disabled?: boolean
  onTextChange: (text: string) => void
  onSearch: (keyword: string) => void
  onSelect: (bookId: number) => void
}

export default function BookPicker({
  sessionId,
  observation,
  text,
  keyword,
  disabled,
  onTextChange,
  onSearch,
  onSelect,
}: BookPickerProps) {
  const detail = useObservationDetail(sessionId, observation.observationId)
  const search = useBookSearch(keyword, { enabled: keyword !== '' })
  const matched = observation.matchedBook
  const candidates = detail.data?.candidates.filter((candidate) => candidate.book.bookId !== matched?.bookId) ?? []
  const results = uniqueBy(search.data?.pages.flatMap((page) => page.content) ?? [], (book) => book.id)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const next = text.trim()
    if (next === '') return
    if (next === keyword) void search.refetch()
    else onSearch(next)
  }

  return (
    <section className="review-picker" aria-label="도서 선택">
      <div>
        <h4 className="action-heading">도서 수동 식별</h4>
        <p className="review-hint">도서명, 청구기호 또는 등록번호로 검색하세요.</p>
      </div>

      {(matched || candidates.length > 0) && (
        <ul className="review-books" aria-label="자동 후보">
          {matched && (
            <BookOption
              title={matched.title}
              lines={matchedLines(matched, '자동 매칭 도서')}
              states={specialStates(matched)}
              disabled={disabled}
              onSelect={() => onSelect(matched.bookId)}
            />
          )}
          {candidates.map(({ rank, reason, book }) => (
            <BookOption
              key={book.bookId}
              title={book.title}
              lines={matchedLines(book, `후보 ${rank}순위${reason ? ` · ${CANDIDATE_REASON_LABEL[reason]}` : ''}`)}
              states={specialStates(book)}
              disabled={disabled}
              onSelect={() => onSelect(book.bookId)}
            />
          ))}
        </ul>
      )}
      {detail.isError && observation.candidateCount > 0 && (
        <div className="scan-detail-notice" role="alert">
          <span>후보를 불러오지 못했습니다.</span>
          <button type="button" className="scan-detail-btn" disabled={detail.isFetching} onClick={() => void detail.refetch()}>
            다시 시도
          </button>
        </div>
      )}

      <form className="review-search" role="search" onSubmit={submit}>
        <span className="review-search-field">
          <input
            type="search"
            aria-label="도서 검색어"
            placeholder="도서명, 청구기호, 등록번호"
            value={text}
            disabled={disabled}
            onKeyDown={keepEscape}
            onChange={(event) => onTextChange(event.target.value)}
          />
          <SearchIcon size={18} />
        </span>
        <button type="submit" className="scan-dialog-btn scan-dialog-btn--confirm" disabled={disabled || text.trim() === ''}>
          검색
        </button>
      </form>

      {keyword === '' ? (
        <p className="review-placeholder">도서를 검색하면 결과가 표시됩니다.</p>
      ) : search.isPending ? (
        <p className="review-placeholder" role="status">
          {search.fetchStatus === 'paused' ? '네트워크 연결을 확인해 주세요.' : '검색하는 중…'}
        </p>
      ) : search.isError && results.length === 0 ? (
        <div className="scan-detail-notice" role="alert">
          <span>도서를 검색하지 못했습니다.</span>
          <button type="button" className="scan-detail-btn" disabled={search.isFetching} onClick={() => void search.refetch()}>
            다시 시도
          </button>
        </div>
      ) : results.length === 0 ? (
        <p className="review-placeholder" role="status">
          검색 결과가 없습니다.
        </p>
      ) : (
        <>
          <ul className="review-books" aria-label="검색 결과">
            {results.map((book) => (
              <BookOption
                key={book.id}
                title={book.title}
                lines={[
                  [book.author, book.publisher].filter(Boolean).join(' · ') || '저자·출판사 정보 없음',
                  `청구기호 ${book.callNumberRaw ?? '미등록'} · 등록번호 ${book.registrationNo}`,
                  `현재 서가 ${book.currentShelf?.shelfCode ?? '미지정'}`,
                ]}
                states={specialStates(book)}
                disabled={disabled}
                onSelect={() => onSelect(book.id)}
              />
            ))}
          </ul>
          {search.isError && (
            <p className="review-error" role="alert">
              목록을 더 불러오지 못했습니다.
            </p>
          )}
          {search.hasNextPage && (
            <button type="button" className="scan-sheet-more" disabled={search.isFetching} onClick={() => void search.loadMore()}>
              {search.isFetchingNextPage ? '불러오는 중…' : '더보기'}
            </button>
          )}
        </>
      )}
    </section>
  )
}
