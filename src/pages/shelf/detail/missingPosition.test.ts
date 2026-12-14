import { describe, expect, it } from 'vitest'
import type { MissingCandidateResponse, MissingCandidateStatus } from '@/types/scan/missingCandidate'
import { compareCallNumbers, estimateExpectedPositions, parseCallNumber, type ReferenceBook } from './missingPosition'

const book = (id: number, callNumber: string) => ({ bookId: id, registrationNo: `R${id}`, title: `도서 ${id}`, callNumber })
const references = (...callNumbers: string[]): ReferenceBook[] =>
  callNumbers.map((callNumber, index) => ({ observationId: index + 1, book: book(index + 1, callNumber) }))
const candidate = (
  candidateId: number,
  callNumber: string,
  status: MissingCandidateStatus = 'PENDING',
): MissingCandidateResponse => ({
  candidateId,
  book: { ...book(1000 + candidateId, callNumber), lifecycleStatus: 'MISSING', currentShelfId: null, currentShelfCode: null },
  expectedShelfId: 1,
  expectedShelfCode: 'A-01',
  consecutiveMissingCount: 1,
  status,
  reviewedBy: null,
  reviewedByName: null,
  reviewedAt: null,
  note: null,
  createdAt: '2026-06-20T17:30:00',
})
/** 추정한 후보의 [후보, 앞 기준, 뒤 기준]. 양끝은 한쪽이 null이다. */
const between = (candidates: MissingCandidateResponse[], refs: ReferenceBook[]) =>
  estimateExpectedPositions(candidates, refs).map((p) => [
    p.candidate.candidateId,
    p.previous?.observationId ?? null,
    p.next?.observationId ?? null,
  ])

describe('청구기호 비교', () => {
  it.each([
    ['005 가1', '005.1 가1'],
    ['005.1 가1', '005.12 가1'],
    ['005.12 가1', '005.2 가1'],
    ['099.9 하9', '100 가1'],
    ['813.7 가9', '813.7 나1'],
    ['813.7 김12', '813.7 김121'],
    ['813.7 김121', '813.7 김13'],
    ['813.7 김12ㄱ', '813.7 김12ㄴ'],
    ['813.7 김12ㄱ', '813.7 김12ㄱ v.2'],
    ['813.7 김12ㄱ v.2', '813.7 김12ㄱ v.10'],
    ['813.7 김12ㄱ c.2', '813.7 김12ㄱ c.3'],
    ['004 박64ㅋ', '005.1 최65ㅈ'],
  ])('%s는 %s보다 앞이다', (first, second) => {
    const [a, b] = [parseCallNumber(first)!, parseCallNumber(second)!]
    expect(Math.sign(compareCallNumbers(a, b))).toBe(-1)
    expect(Math.sign(compareCallNumbers(b, a))).toBe(1)
  })

  it('소수점 끝의 0은 같은 분류다', () => {
    expect(compareCallNumbers(parseCallNumber('120.10 가1')!, parseCallNumber('120.1 가1')!)).toBe(0)
  })

  it.each(['', '813.7', '813.7 미', 'R 813.7 김12', '81 김12', '813.7 AB12', '813.7 김12 부록'])(
    '"%s"는 해석하지 않는다',
    (text) => {
      expect(parseCallNumber(text)).toBeNull()
    },
  )
})

describe('예상 위치', () => {
  const ordered = references('110.01 가1', '110.02 가2', '110.03 가3', '110.04 가4')

  it('E-01의 009번이 빠지면 008번과 010번 사이에만 자리를 둔다', () => {
    const refs = references(...['001', '002', '003', '004', '005', '006', '007', '008', '010'].map(n => 'TMP E01-' + n))
    expect(between([candidate(1, 'TMP E01-009')], refs)).toEqual([[1, 8, 9]])
  })

  it('같은 계열의 연속 누락과 양끝을 구별하고, 찾은 도서는 제외한다', () => {
    const candidates = [
      candidate(1, '열람  A-003'), candidate(2, '열람 A-004', 'FOUND'),
      candidate(3, '열람 A-002'), candidate(4, '열람 A-000'), candidate(5, '열람 A-006'),
    ]
    expect(between(candidates, references('열람 A-001', '열람 A-005'))).toEqual([
      [4, null, 1], [3, 1, 2], [1, 1, 2], [5, 2, null],
    ])
  })

  it.each([
    ['다른 접두어', 'TMP E02-009', 'TMP E01-008', 'TMP E01-010'],
    ['자릿수 불일치', 'TMP E01-9', 'TMP E01-008', 'TMP E01-010'],
    ['다른 계열이 섞인 서가', 'TMP E01-009', 'TMP E01-008', 'TMP E02-010'],
    ['같은 번호', 'TMP E01-008', 'TMP E01-008', 'TMP E01-010'],
    ['뒤집힌 순서', 'TMP E01-009', 'TMP E01-010', 'TMP E01-008'],
  ])('일련번호로 위치를 확정하기 어려운 경우에는 추정하지 않는다 (%s)', (_, target, left, right) => {
    expect(between([candidate(1, target)], references(left, right))).toEqual([])
  })

  it('자리가 하나로 정해지면 앞뒤의 기준 도서를 알려 준다', () => {
    expect(between([candidate(1, '110.025 가9')], ordered)).toEqual([[1, 2, 3]])
  })

  it('자리와 떨어진 곳의 순서가 어긋나도 후보를 넘나들지 않으면 추정한다', () => {
    expect(between([candidate(1, '110.05 가9')], references('110.02 가1', '110.01 가2', '110.08 가3'))).toEqual([
      [1, 2, 3],
    ])
  })

  it.each<[string, string, string[], [number | null, number | null]]>([
    ['첫 기준 도서 앞', '109 가9', ['110.01 가1', '110.02 가2'], [null, 1]],
    ['마지막 기준 도서 뒤', '813.7 미9', ['110.01 가1', '110.02 가2'], [2, null]],
    ['기준 도서 하나의 앞', '110 가9', ['110.1 가1'], [null, 1]],
    ['기준 도서 하나의 뒤', '110.2 가9', ['110.1 가1'], [1, null]],
    ['같은 청구기호가 이어지는 배열의 뒤', '111 가9', ['110.1 가1', '110.1 가1', '110.2 가2'], [3, null]],
    ['해석할 수 없는 도서를 건너뛴 배열의 앞', '109 가9', ['별치', '110.1 가1', '110.2 가2'], [null, 2]],
  ])('%s에 놓을 수 있으면 한쪽 이웃만 알려 준다', (_label, target, refs, neighbors) => {
    expect(between([candidate(1, target)], references(...refs))).toEqual([[1, ...neighbors]])
  })

  it.each<[string, string, string[]]>([
    ['순서가 어긋난 배열의 앞', '109 가9', ['110.2 가1', '110.1 가2', '110.3 가3']],
    ['순서가 어긋난 배열의 뒤', '813.7 미9', ['110.2 가1', '110.9 가2', '110.1 가3']],
    ['거꾸로 놓인 서가의 앞', '109 가9', ['110.3 가1', '110.1 가2']],
    ['거꾸로 놓인 서가의 뒤', '111 가9', ['110.3 가1', '110.1 가2']],
    ['첫 기준 도서와 같은 청구기호', '110.01 가1', ['110.01 가1', '110.02 가2']],
    ['마지막 기준 도서와 같은 청구기호', '110.02 가2', ['110.01 가1', '110.02 가2']],
    ['가운데 기준 도서와 같은 청구기호', '110.02 가2', ['110.01 가1', '110.02 가2', '110.03 가3']],
    ['순서가 반복되는 서가의 가운데', '110.4 가9', ['110.3 가1', '110.5 가2', '110.1 가3', '110.6 가4']],
    ['거꾸로 놓인 서가의 가운데', '110.2 가9', ['110.3 가1', '110.1 가2']],
    ['기준 도서 없음', '110.2 가9', []],
    ['해석할 수 있는 기준 도서 없음', '110.2 가9', ['별치 110.1', 'R 110.3 가3']],
    ['해석할 수 없는 후보', 'R 110.2 가9', ['110.1 가1', '110.3 가2']],
  ])('%s이면 추정하지 않는다', (_label, target, refs) => {
    expect(between([candidate(1, target)], references(...refs))).toEqual([])
  })

  it('같은 곳의 여러 후보는 청구기호 순서이고, 청구기호까지 같으면 후보 번호 순서다', () => {
    const candidates = [
      candidate(1, '111.2 가1'),
      candidate(2, '109.2 가2'),
      candidate(3, '110.025 가3'),
      candidate(4, '111.1 가4'),
      candidate(5, '109.1 가5'),
      candidate(7, '110.022 가6'),
      candidate(6, '110.022 가6'),
    ]
    expect(between(candidates, ordered)).toEqual([
      [5, null, 1],
      [2, null, 1],
      [6, 2, 3],
      [7, 2, 3],
      [3, 2, 3],
      [4, 4, null],
      [1, 4, null],
    ])
  })

  it('양끝에서도 종결된 후보는 뺀다', () => {
    const candidates = [candidate(1, '109 가1', 'FOUND'), candidate(2, '111 가2', 'RESOLVED'), candidate(3, '111 가3')]
    expect(between(candidates, ordered)).toEqual([[3, 4, null]])
  })

  it('해석할 수 없는 기준 도서는 건너뛴다', () => {
    expect(between([candidate(1, '110.2 가9')], references('110.1 가1', '별치', '110.3 가3'))).toEqual([[1, 1, 3]])
  })

  it('종결된 후보는 빼고, 나머지는 청구기호 순서다', () => {
    const candidates = [
      candidate(1, '110.035 가1', 'LOST_CANDIDATE'),
      candidate(2, '110.015 가2', 'NOT_FOUND'),
      candidate(3, '110.016 가3', 'FOUND'),
      candidate(4, '110.017 가4', 'RESOLVED'),
      candidate(5, '110.012 가5'),
    ]
    expect(between(candidates, ordered).map(([id]) => id)).toEqual([5, 2, 1])
  })
})
