import { useId } from 'react'
import { MISPLACED_CHOICE } from './misplacedText'

interface RelocationChoiceProps {
  /** 도서를 옮길 정상 배치 서가. 확인하지 못했으면 null */
  expectedShelfCode: string | null
  sameShelf: boolean
  checked: boolean
  disabled: boolean
  onSelect: () => void
}

/** 오배치 도서의 이동 안내와 조치 선택. 도서를 옮긴 사서가 직접 고르도록 처음에는 고르지 않는다. */
export default function RelocationChoice({ expectedShelfCode, sameShelf, checked, disabled, onSelect }: RelocationChoiceProps) {
  const descriptionId = useId()
  return (
    <>
      {expectedShelfCode && (
        <p className="action-guide">
          {sameShelf
            ? <>이 서가에서 <strong>청구기호 순서</strong>에 맞게 옮겨 주세요.</>
            : <>이 도서를 <strong>{expectedShelfCode} 서가</strong>로 옮겨 주세요.</>}
        </p>
      )}
      <fieldset className="action-choices" disabled={disabled}>
        <legend>조치 결과</legend>
        <label>
          <input type="radio" checked={checked} aria-describedby={descriptionId} onChange={onSelect} />
          {MISPLACED_CHOICE.label}
        </label>
        <p id={descriptionId}>{sameShelf ? '도서를 올바른 순서로 옮겼습니다.' : MISPLACED_CHOICE.description}</p>
      </fieldset>
    </>
  )
}
