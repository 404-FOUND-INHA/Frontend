import type { BookCreateRequest, BookShelf } from '@/types/book'

export const BOOK_FIELDS = [
  { key: 'registrationNo', label: '등록번호', required: true, max: 50 },
  { key: 'title', label: '도서명', required: true, max: 255 },
  { key: 'callNumberRaw', label: '청구기호', required: true, max: 150 },
  { key: 'classificationNo', label: '분류기호', required: true, max: 50 },
  { key: 'bookSymbol', label: '도서기호', required: true, max: 50 },
  { key: 'author', label: '저자', required: false, max: 255 },
  { key: 'publisher', label: '출판사', required: false, max: 255 },
  { key: 'isbn', label: 'ISBN', required: false, max: 13 },
  { key: 'publishedYear', label: '발행연도', required: false, max: 4 },
] as const

const SHELF_COLUMN = { key: 'shelfCode', label: '서가코드' } as const
const CSV_COLUMNS = [...BOOK_FIELDS, SHELF_COLUMN]
export const CSV_TEMPLATE = '\uFEFF' + CSV_COLUMNS.map(({ label }) => label).join(',') + '\r\n'
type BookInput = Partial<Record<typeof CSV_COLUMNS[number]['key'], string>>

export function bookRequest(input: BookInput, shelves: readonly BookShelf[] | undefined): BookCreateRequest {
  const fields = { ...input }
  for (const { key, label, max, required } of BOOK_FIELDS) {
    const value = input[key]?.trim() ?? ''
    if (required && !value) throw new Error(`필수 항목이 비어 있습니다 (${label}).`)
    if (value.length > max) throw new Error(`${label} 입력값이 ${max}자를 초과합니다.`)
    fields[key] = value
  }
  if (fields.isbn && !/^(\d{10}|\d{13})$/.test(fields.isbn)) throw new Error('ISBN은 숫자 10자리 또는 13자리로 입력해 주세요.')
  if (fields.publishedYear && !/^\d{1,4}$/.test(fields.publishedYear)) throw new Error('발행연도는 네 자리 이내의 숫자로 입력해 주세요.')
  const code = fields.shelfCode?.trim()
  if (code && !shelves) throw new Error('서가 목록을 불러온 뒤 다시 등록해 주세요.')
  const shelf = code ? shelves?.find((s) => s.shelfCode === code) : undefined
  if (code && !shelf) throw new Error(`사용 중인 서가에서 “${code}” 코드를 찾을 수 없습니다.`)
  return {
    registrationNo: fields.registrationNo!, title: fields.title!, callNumberRaw: fields.callNumberRaw!,
    classificationNo: fields.classificationNo!, bookSymbol: fields.bookSymbol!,
    author: fields.author || undefined, publisher: fields.publisher || undefined, isbn: fields.isbn || undefined,
    publishedYear: fields.publishedYear ? Number(fields.publishedYear) : undefined,
    expectedShelfId: shelf?.id, currentShelfId: shelf?.id,
  }
}

export async function booksFromCsv(text: string, shelves: readonly BookShelf[] | undefined) {
  const { parse } = await import('csv-parse/browser/esm/sync')
  let records: string[][]
  try {
    records = parse(text, { bom: true, skip_empty_lines: true, trim: true })
  } catch (error) {
    const line = error instanceof Error && 'lines' in error ? ` (${error.lines}행)` : ''
    throw new Error(`CSV 형식을 확인해 주세요${line}. 각 행의 열 개수와 큰따옴표를 확인하세요.`)
  }
  const [header, ...rows] = records
  if (!header || !rows.length) throw new Error('제목 행과 도서 한 권 이상을 입력해 주세요.')
  const keys = header.map((name) => {
    const column = CSV_COLUMNS.find(({ label, key }) => name === label || name === key)
    if (!column) throw new Error(`양식에 없는 열입니다 (${name}).`)
    return column.key
  })
  if (new Set(keys).size !== keys.length) throw new Error('같은 열 이름이 두 번 들어 있습니다.')
  for (const field of BOOK_FIELDS) {
    if (field.required && !keys.includes(field.key)) throw new Error(`필수 열이 없습니다 (${field.label}).`)
  }
  const numbers = new Set<string>()
  return rows.map((row, index) => {
    try {
      const input = Object.fromEntries(keys.map((key, i) => [key, row[i]]))
      const book = bookRequest(input, shelves)
      if (numbers.has(book.registrationNo)) throw new Error(`파일에 같은 등록번호가 있습니다 (${book.registrationNo}).`)
      numbers.add(book.registrationNo)
      return book
    } catch (error) {
      if (error instanceof Error) throw new Error(`${index + 1}번째 도서 · ${error.message}`)
      throw error
    }
  })
}
