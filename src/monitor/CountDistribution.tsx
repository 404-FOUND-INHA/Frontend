import { motion } from 'motion/react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRightIcon } from '@/components/common/icons'
import { countShares } from './countShares'

interface CountGroup {
  label: string
  count: number
  color: string
  to?: string
}

/** The bar and the rows show the same counts. Only the rows are announced. */
export default function CountDistribution({ groups, total, label }: {
  groups: CountGroup[]
  total: number
  label: string
}) {
  const [active, setActive] = useState(-1)
  const shares = countShares(groups.map(group => group.count), total)
  return (
    <div className="distribution" role="group" aria-label={label}>
      {shares && (
        <motion.div className="distribution-bar" aria-hidden="true" style={{ originX: 0 }}
          initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.4 }}
          onMouseLeave={() => setActive(-1)}>
          {groups.map((group, index) => (
            <span key={group.label} style={{ flex: group.count, backgroundColor: group.color }}
              data-muted={active >= 0 && active !== index}
              onMouseEnter={() => setActive(index)} />
          ))}
        </motion.div>
      )}
      <ul>
        {groups.map(({ label, count, color, to }, index) => {
          const content = (
            <>
              <span className="distribution-label"><i style={{ backgroundColor: color }} />{label}</span>
              <strong>{count.toLocaleString('ko-KR')}권</strong>
              {shares && <span className="distribution-percent">{shares[index]}</span>}
              {to && <ChevronRightIcon size={16} />}
            </>
          )
          return (
            <li key={label} data-active={active === index}
              onFocus={() => setActive(index)} onBlur={() => setActive(-1)}
              onMouseEnter={() => setActive(index)} onMouseLeave={() => setActive(-1)}>
              {to ? <Link to={to}>{content}</Link> : <div>{content}</div>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
