import { useReducedMotion } from 'motion/react'
import { Pie, PieChart, Sector, type PieSectorShapeProps } from 'recharts'
import { useNavigate } from 'react-router-dom'

interface Props {
  items: { label: string; count: number; color: string; to: string }[]
  active: number
  onInspect: (index: number) => void
}

export default function CollectionRing({ items, active, onInspect }: Props) {
  const navigate = useNavigate()
  const reduced = useReducedMotion()
  return (
    <PieChart responsive width="100%" height="100%" accessibilityLayer={false}
      margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
      <Pie data={items} dataKey="count" nameKey="label" innerRadius="72%" outerRadius="94%"
        startAngle={90} endAngle={-270} stroke="none" rootTabIndex={-1}
        animationBegin={0} animationDuration={420} isAnimationActive={!reduced}
        onMouseEnter={(_, index) => onInspect(index)} onMouseLeave={() => onInspect(-1)}
        onClick={(_, index) => void navigate(items[index].to)}
        shape={({ index, cx, cy, startAngle, endAngle, innerRadius, outerRadius }: PieSectorShapeProps) => (
          <Sector cx={cx} cy={cy} startAngle={startAngle} endAngle={endAngle} innerRadius={innerRadius}
            outerRadius={index === active ? outerRadius * 1.055 : outerRadius}
            fill={items[index].color} opacity={active < 0 || index === active ? 1 : 0.42} />
        )} />
    </PieChart>
  )
}
