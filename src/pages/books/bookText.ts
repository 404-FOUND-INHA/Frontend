import type { BookDetail, LoanStatus } from '@/types/book'
import type { BookLifecycleStatus } from '@/types/scan/analysis'

export const lifecycleLabels: Record<BookLifecycleStatus, string> = {
  NORMAL: '정상', MISSING: '소재불명', DAMAGED: '훼손', DISPOSED: '제적',
}

export const loanLabels: Record<LoanStatus, string> = {
  AVAILABLE: '대출 가능', ON_LOAN: '대출 중', RESERVED: '예약', LOST: '분실',
}

export function callNumberText(book: Pick<BookDetail, 'callNumberRaw' | 'copyNumber'>) {
  const call = book.callNumberRaw?.trim() ?? ''
  const copy = book.copyNumber?.trim()
  if (!copy) return call || '미등록'
  const suffix = /^\d+$/.test(copy) ? `c.${copy}` : copy
  return [call.replace(/\s+c\s*\.\s*\d+$/i, ''), suffix].join(' ').trim()
}
