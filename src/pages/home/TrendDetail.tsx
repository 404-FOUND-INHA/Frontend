import { Line, LineChart, ReferenceDot, ReferenceLine, XAxis, YAxis } from 'recharts'

export default function TrendDetail({ values, active }: { values: (number | null)[]; active: number }) {
  const data = values.map((count, index) => ({ index, count }))
  const max = Math.max(1, ...values.map(v => v ?? 0))
  return (
    <LineChart responsive width="100%" height={120} data={data} accessibilityLayer={false}
      margin={{ top: 30, right: 0, bottom: 12, left: 0 }}>
      <XAxis hide scale="band" dataKey="index" />
      <YAxis hide domain={[0, max]} />
      {[0, max / 2, max].map(level => <ReferenceLine key={level} y={level} stroke="var(--slate-5)" />)}
      {active >= 0 && <ReferenceLine x={active} stroke="var(--slate-9)" strokeDasharray="3 3" />}
      <Line dataKey="count" type="linear" connectNulls={false} stroke="currentColor" strokeWidth={2.5}
        dot={false} activeDot={false} isAnimationActive={false} />
      {data.map(({ count, index }) => (
        <ReferenceDot key={index} x={index} y={count ?? max / 2} fill="currentColor" stroke="white"
          r={count === null ? 0 : index === active ? 6 : 4}
          label={{ position: 'top', fill: 'var(--app-text)', value: count === null ? '—' : count.toLocaleString('ko-KR') + '권' }} />
      ))}
    </LineChart>
  )
}
