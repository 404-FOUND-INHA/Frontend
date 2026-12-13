import { useReducedMotion } from 'motion/react'
import { Bar, BarChart, ReferenceDot, ReferenceLine, Tooltip, XAxis, YAxis, type XAxisTickContentProps } from 'recharts'
import { scoreText } from '../detail/disposalReviewView'
import { barSegments, weightText, type EvidenceRow } from './evidenceView'

function MetricName({ x, y, payload }: XAxisTickContentProps) {
  return (
    <text className="ev-name" x={x} y={y} textAnchor="middle">
      {String(payload.value).split(' ').map(word => (
        <tspan key={word} x={x} dy="1.15em">{word}</tspan>
      ))}
    </text>
  )
}

export default function EvidenceChart({ rows, threshold }: { rows: EvidenceRow[]; threshold: number | null }) {
  const reduced = useReducedMotion()
  const data = rows.map(row => ({
    ...row,
    ...barSegments(row.score, threshold),
    label: scoreText(row.score) + '점',
  }))
  const ticks = [0, 50, 100].filter(value => threshold === null || Math.abs(value - threshold) >= 12)
  if (threshold !== null) ticks.push(threshold)
  const barProps = { stackId: 'score', maxBarSize: 62, animationDuration: 400, isAnimationActive: !reduced }

  return (
    <BarChart responsive width="100%" height="100%" data={data} aria-label="평가 지표별 막대그래프"
      margin={{ top: 28, right: 4, bottom: 2, left: 0 }} barCategoryGap="22%">
      <XAxis dataKey="name" interval={0} tick={MetricName} tickLine={false} height={46}
        axisLine={{ stroke: 'var(--slate-6)' }} />
      <YAxis domain={[0, 100]} width={36} ticks={ticks.sort((a, b) => a - b)} tickFormatter={scoreText}
        tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--slate-11)' }} />
      {threshold !== null && (
        <ReferenceLine y={threshold} stroke="var(--amber-11)" strokeDasharray="5 4" strokeWidth={1.5} />
      )}
      <Bar {...barProps} dataKey="base" fill="var(--ev-base)" />
      <Bar {...barProps} dataKey="over" fill="var(--ev-over)" />
      {/* 초과분이 0인 막대와 0점도 전체 점수를 표시한다. */}
      {data.map(metric => (
        <ReferenceDot key={metric.type} x={metric.name} y={metric.base + metric.over} r={0}
          label={{ value: metric.label, position: 'top', offset: 7, fill: 'var(--app-text)', className: 'ev-value' }} />
      ))}
      <Tooltip cursor={{ fill: 'var(--slate-3)', opacity: 0.55 }} isAnimationActive={false}
        content={({ active, label }) => {
          const metric = data.find(row => row.name === label)
          if (!active || !metric) return null
          return (
            <div className="ev-tooltip">
              <strong>{metric.name} {metric.label}</strong>
              {metric.weight !== null && <span>반영 비중 {weightText(metric.weight)}</span>}
              {threshold !== null && <span>기준 {scoreText(threshold)}점</span>}
            </div>
          )
        }} />
    </BarChart>
  )
}
