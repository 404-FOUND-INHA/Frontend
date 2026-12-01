export interface BookShelf {
  id: number
  shelfCode: string
}

export interface BookSummary {
  id: number
  title: string
  author: string | null
  publisher: string | null
  publishedYear: number | null
  isbn: string | null
  registrationNo: string
  callNumberRaw: string | null
  currentShelf: BookShelf | null
}

export interface BookDetail extends BookSummary {
  expectedShelf: BookShelf | null
  loanStatus: 'AVAILABLE' | 'ON_LOAN' | 'RESERVED' | 'LOST'
}
