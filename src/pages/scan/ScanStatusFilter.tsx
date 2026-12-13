import { motion } from 'motion/react'
import { STATUS_FILTERS, type StatusFilterKey } from './scanListView'

interface ScanStatusFilterProps {
  value: StatusFilterKey
  refreshing: boolean
  onChange: (key: StatusFilterKey) => void
}

/** 상태 필터 칩. 선택 상태는 부모(URL)가 가진다. */
export default function ScanStatusFilter({ value, refreshing, onChange }: ScanStatusFilterProps) {
  return (
    <div className="scan-filter" role="group" aria-label="상태 필터">
      {STATUS_FILTERS.map((filter) => (
        <button
          key={filter.key}
          type="button"
          className={filter.key === value ? 'scan-chip scan-chip--on' : 'scan-chip'}
          aria-pressed={filter.key === value}
          onClick={() => onChange(filter.key)}
        >
          {filter.label}
          {filter.key === value && <motion.span className="scan-mark" layoutId="scan-mark" aria-hidden />}
        </button>
      ))}
      <span className="scan-refresh" role="status">{refreshing && '갱신 중…'}</span>
    </div>
  )
}
