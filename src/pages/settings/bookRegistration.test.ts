import { describe, expect, it } from 'vitest'
import { bookRequest, booksFromCsv, CSV_TEMPLATE } from './bookRegistration'
import { createScanStore } from '@/mocks/scan/store'
import { createSeedData } from '@/mocks/scan/seed'

const header = '등록번호,도서명,분류기호,도서기호,청구기호'
const row = '0001,서가 안내,005,가1,005 가1'

describe('도서 등록', () => {
  it('엑셀 BOM, 다른 열 순서, 큰따옴표, 줄바꿈 및 앞자리 0을 보존한다', async () => {
    const [book] = await booksFromCsv('\uFEFF' + header + ',서가코드\r\n0001,"서가, ""안내""\n상",005,가1,005 가1,A-01\r\n', [{ id: 1, shelfCode: 'A-01' }])
    expect(book).toMatchObject({ registrationNo: '0001', title: '서가, "안내"\n상', classificationNo: '005', currentShelfId: 1, expectedShelfId: 1 })
  })

  it('다운로드 양식으로 서가 미지정 도서를 등록하고 목업 검색과 상세에서 조회한다', async () => {
    const store = createScanStore(createSeedData())
    const books = await booksFromCsv(CSV_TEMPLATE + 'BOOK-001,서가 안내,005 가1,005,가1,김사서,도서관,0123456789,2024,', [])
    expect(store.registerBooks(books)).toBe(1)
    const result = store.searchBooks('BOOK-001', 0, 10).content[0]
    expect(store.getBook(result.id)).toMatchObject({ title: '서가 안내', author: '김사서', isbn: '0123456789', currentShelf: null, publishedYear: 2024 })
    expect(() => store.registerBooks([{ ...books[0], registrationNo: 'BOOK-002' }, books[0]])).toThrow()
    expect(store.searchBooks('BOOK-002', 0, 10).totalElements).toBe(0)
  })

  it.each([
    [header, '한 권 이상'], [header + '\n' + row + '\n' + row, '같은 등록번호'],
    [header + '\n0001,,005,가1,005 가1', '도서명'], ['등록번호,도서명\n0001,서가 안내', '필수 열'],
    [header + '\n"unclosed', 'CSV 형식'], [header + ',서가코드\n' + row + ',unknown', '사용 중인 서가'],
  ])('잘못된 파일은 등록 요청 전에 거부한다', async (csv, message) => {
    await expect(booksFromCsv(csv, [])).rejects.toThrow(message)
  })

  it('단권 등록에도 같은 필수 입력과 ISBN 규칙을 적용한다', () => {
    expect(() => bookRequest({}, [])).toThrow('등록번호')
    expect(() => bookRequest({ registrationNo: '1', title: '책', callNumberRaw: '005 가1', classificationNo: '005', bookSymbol: '가1', isbn: 'abc' }, [])).toThrow('ISBN')
  })
})
