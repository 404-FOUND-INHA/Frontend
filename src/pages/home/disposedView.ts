import type { DisposalDecisionResponse } from '@/types/disposal/decision'
import { isValidIsoDate } from '@/utils/calendarDate'

/** 처음에 보여 주는 권수. 더보기를 누를 때마다 이만큼 더 보여 준다. */
export const DISPOSED_VISIBLE_STEP = 30

export const DISPOSED_SORTS = {
  recent: '최근 확정순',
  oldest: '오래된 확정순',
  high: '점수 높은순',
  low: '점수 낮은순',
  title: '제목순',
}

export const MEMO_OPTIONS = { '': '전체', with: '메모 있음', without: '메모 없음' }

export const EMPTY_DISPOSED_FILTERS = {
  shelf: '', session: '', from: '', to: '', minScore: '', maxScore: '', memo: '',
}
export type DisposedFilters = typeof EMPTY_DISPOSED_FILTERS

export function readDisposedFilters(params: URLSearchParams): DisposedFilters {
  const value = (key: string) => params.get(key) ?? ''
  const id = (key: string) => /^[1-9]\d*$/.test(value(key)) ? value(key) : ''
  const date = (key: string) => isValidIsoDate(value(key)) ? value(key) : ''
  const score = (key: string) => {
    const raw = value(key)
    const n = Number(raw)
    return raw.trim() && n >= 0 && n <= 100 ? String(n) : ''
  }
  return {
    shelf: value('shelf') === 'none' ? 'none' : id('shelf'),
    session: id('session'),
    from: date('from'),
    to: date('to'),
    minScore: score('minScore'),
    maxScore: score('maxScore'),
    memo: Object.hasOwn(MEMO_OPTIONS, value('memo')) ? value('memo') : '',
  }
}

/** 해당 자료실의 전체 확정 내역에서 선택지를 만든다. */
export function disposedOptions(items: readonly DisposalDecisionResponse[]) {
  const shelves = new Map<string, string>()
  const sessions = new Map<string, string>()
  for (const { shelf, sessionId, sessionName } of items) {
    if (shelf) shelves.set(String(shelf.shelfId), shelf.shelfCode)
    else shelves.set('none', '서가 미지정')
    sessions.set(String(sessionId), `#${sessionId} · ${sessionName}`)
  }
  return {
    shelves: new Map([...shelves].sort((a, b) => a[1].localeCompare(b[1], 'ko', { numeric: true }))),
    sessions,
  }
}

export function disposedTags(filters: DisposedFilters, options: ReturnType<typeof disposedOptions>) {
  const { shelf, session, from, to, minScore, maxScore, memo } = filters
  const tags: { label: string; clear: Partial<DisposedFilters> }[] = []
  if (shelf) tags.push({ label: options.shelves.get(shelf) ?? `서가 #${shelf}`, clear: { shelf: '' } })
  if (session) tags.push({ label: options.sessions.get(session) ?? `점검 #${session}`, clear: { session: '' } })
  if (from || to) {
    const dates = from && to ? (from === to ? from : `${from} ~ ${to}`) : from ? `${from}부터` : `${to}까지`
    tags.push({ label: `확정일 ${dates}`, clear: { from: '', to: '' } })
  }
  if (minScore || maxScore) {
    const scores = minScore === maxScore ? minScore : `${minScore || 0}~${maxScore || 100}`
    tags.push({ label: `폐기 점수 ${scores}점`, clear: { minScore: '', maxScore: '' } })
  }
  if (memo) tags.push({ label: memo === 'with' ? '메모 있음' : '메모 없음', clear: { memo: '' } })
  return tags
}

const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, '')

/** 확정일은 서버의 현지 날짜를 그대로 비교하고 마지막 날까지 포함한다. */
export function searchDisposed(
  items: readonly DisposalDecisionResponse[],
  keyword: string,
  filters: DisposedFilters = EMPTY_DISPOSED_FILTERS,
  sort = 'recent',
): DisposalDecisionResponse[] {
  const needle = normalize(keyword)
  const { shelf, session, from, to, minScore, maxScore, memo } = filters
  const matches = items.filter((item) => {
    if (shelf && String(item.shelf?.shelfId ?? 'none') !== shelf) return false
    if (session && String(item.sessionId) !== session) return false
    if (from && item.decidedAt.slice(0, 10) < from) return false
    if (to && item.decidedAt.slice(0, 10) > to) return false
    if (minScore && (item.finalScore === null || item.finalScore < Number(minScore))) return false
    if (maxScore && (item.finalScore === null || item.finalScore > Number(maxScore))) return false
    if (memo && Boolean(item.memo?.trim()) !== (memo === 'with')) return false
    return !needle || [item.title, item.callNumber, item.registrationNo].some((field) => normalize(field).includes(needle))
  })
  // API의 기본 순서는 최근 확정순이다. 점수가 없는 도서는 점수 정렬 방향과 무관하게 마지막에 둔다.
  if (sort === 'oldest') return matches.reverse()
  if (sort === 'title') return matches.sort((a, b) => a.title.localeCompare(b.title, 'ko'))
  if (sort === 'high' || sort === 'low') {
    return matches.sort((a, b) => {
      if (a.finalScore === null || b.finalScore === null) return Number(a.finalScore === null) - Number(b.finalScore === null)
      return sort === 'high' ? b.finalScore - a.finalScore : a.finalScore - b.finalScore
    })
  }
  return matches
}

export function disposedCountText(total: number, matched: number, keyword: string, filtered = false): string {
  return filtered || keyword.trim() ? `검색 결과 ${matched}권 / 총 ${total}권` : `총 ${total}권`
}
