import type { BookLifecycleStatus } from './scan/analysis'
import type { PageResponse } from './scan/api'
import type { MissingCandidateStatus } from './scan/missingCandidate'
import type { LoanStatus } from './book'

export type CatalogView = 'ALL' | 'CANDIDATE' | 'CONFIRMED'
export type CatalogSort = 'RECENT' | 'TITLE' | 'CALL_NUMBER' | 'YEAR'

export interface CatalogFilter {
  zone?: string
  floorNo?: number
  shelfId?: number
  unassigned?: boolean
  keyword?: string
  lifecycleStatus?: BookLifecycleStatus
  loanStatus?: LoanStatus
  category?: string
  fromYear?: number
  toYear?: number
  sort?: CatalogSort
  view: CatalogView
  page: number
}

export interface CatalogItem {
  id: number
  title: string
  registrationNo: string
  callNumberRaw: string
  copyNumber: string | null
  shelfCode: string | null
  lifecycleStatus: BookLifecycleStatus
  loanStatus: LoanStatus
  publishedYear: number | null
  disposal: Exclude<CatalogView, 'ALL'> | null
}

export interface BookCatalog {
  counts: { total: number; candidates: number; confirmed: number; evaluatedAt: string | null }
  books: PageResponse<CatalogItem>
}

export interface CatalogStatistics {
  counts: BookCatalog['counts']
  statuses: { status: BookLifecycleStatus; count: number }[]
  loans: { status: LoanStatus; count: number }[]
  rooms: { zone: string | null; floorNo: number | null; shelfId: number | null; shelfCode: string | null; count: number }[]
}

export interface Inspection {
  sessionId: number
  sessionName: string
  inspectedAt: string
  shelfCode: string | null
  result: 'NORMAL' | 'MISPLACED' | 'RELOCATED' | MissingCandidateStatus
  finalScore: number | null
  evaluatedAt: string | null
}
