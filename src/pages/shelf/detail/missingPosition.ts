import type { MissingCandidateResponse } from '@/types/scan/missingCandidate'
import type { BookBrief } from '@/types/scan/review'
import { CLOSED_STATUSES } from '../shelfMapModel'

// 소재불명 후보의 예상 위치(순수 함수). 후보에는 서가 안의 위치가 없어, 이 서가에서 정상으로 확인한 도서의
// 청구기호와 비교해 정상 배치 순서상 어디(두 도서 사이, 첫 도서 앞, 마지막 도서 뒤)에 있어야 하는지만 추정한다.
// 관측한 위치나 빈 자리가 아니다.
//
// 청구기호의 정렬 규칙은 API 계약에 없다. 분류기호(소수) → 저자기호(성 → 숫자를 소수처럼 → 서명기호) → 권차 → 복본
// 순서라고 가정하며, 이 형식으로 읽을 수 없는 청구기호(별치기호 등)는 추정에 쓰지 않는다.

interface CallNumber {
  classNo: string
  classDecimal: string
  surname: string
  authorNo: string
  workMark: string
  volume: number
  copy: number
}

const CALL_NUMBER =
  /^(\d{3})(?:\.(\d+))?\s+([가-힣])(\d+)([ㄱ-ㅎ가-힣]*)(?:\s+v\.\s*(\d+))?(?:\s+c\.\s*(\d+))?$/

export function parseCallNumber(text: string): CallNumber | null {
  const match = CALL_NUMBER.exec(text.trim())
  if (!match) return null
  const [, classNo, classDecimal = '', surname, authorNo, workMark, volume, copy] = match
  return {
    classNo,
    classDecimal: classDecimal.replace(/0+$/, ''),
    surname,
    authorNo,
    workMark,
    volume: Number(volume ?? 0),
    copy: Number(copy ?? 0),
  }
}

/** 문자 코드 순서. 숫자 문자열은 소수점 아래 자릿수의 크기 순서(12 < 121 < 13)가 된다. */
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export function compareCallNumbers(a: CallNumber, b: CallNumber): number {
  return (
    byText(a.classNo, b.classNo) ||
    byText(a.classDecimal, b.classDecimal) ||
    byText(a.surname, b.surname) ||
    byText(a.authorNo, b.authorNo) ||
    byText(a.workMark, b.workMark) ||
    a.volume - b.volume ||
    a.copy - b.copy
  )
}

/** 위치의 기준이 되는 도서: 이 서가에서 정상으로 확인한 관측 */
export interface ReferenceBook {
  observationId: number
  book: BookBrief
}

/** 두 기준 도서 사이면 둘 다, 양끝이면 한쪽이 null이다. */
export interface ExpectedPosition {
  candidate: MissingCandidateResponse
  /** 청구기호가 앞서는 기준 도서 가운데 마지막. 첫 기준 도서 앞이면 null */
  previous: ReferenceBook | null
  /** 청구기호가 뒤서는 기준 도서 가운데 처음. 마지막 기준 도서 뒤면 null */
  next: ReferenceBook | null
}

/**
 * references는 관측 순서다. 앞의 도서는 모두 후보보다 앞서고 뒤의 도서는 모두 뒤서서 자리가 하나로 정해질 때
 * 추정한다. 양끝은 한쪽 이웃이 없으므로 기준 도서 전체가 청구기호 순서로 놓여 있을 때만 추정한다.
 * 후보와 같은 청구기호의 기준 도서가 있거나, 기준 도서가 없거나, 종결된 후보는 결과에 없다. 결과는 청구기호 순서다.
 */
export function estimateExpectedPositions(
  candidates: readonly MissingCandidateResponse[],
  references: readonly ReferenceBook[],
): ExpectedPosition[] {
  const parsed = references.flatMap((reference) => {
    const callNumber = parseCallNumber(reference.book.callNumber)
    return callNumber ? [{ reference, callNumber }] : []
  })
  /** 기준 도서가 관측 순서대로 청구기호 순서인가. 같은 청구기호가 이어지는 것은 괜찮다. */
  const sorted = parsed.every(
    ({ callNumber }, index) => index === 0 || compareCallNumbers(parsed[index - 1].callNumber, callNumber) <= 0,
  )

  return candidates
    .flatMap((candidate) => {
      const target = CLOSED_STATUSES.has(candidate.status) ? null : parseCallNumber(candidate.book.callNumber)
      if (!target || parsed.length === 0) return []
      const order = parsed.map(({ callNumber }) => Math.sign(compareCallNumbers(callNumber, target)))
      const split = order.filter((sign) => sign < 0).length
      if (!order.every((sign, index) => sign === (index < split ? -1 : 1))) return []
      if (!sorted && (split === 0 || split === order.length)) return []
      const position: ExpectedPosition = {
        candidate,
        previous: parsed[split - 1]?.reference ?? null,
        next: parsed[split]?.reference ?? null,
      }
      return [{ target, position }]
    })
    .sort((a, b) => compareCallNumbers(a.target, b.target) || a.position.candidate.candidateId - b.position.candidate.candidateId)
    .map(({ position }) => position)
}
