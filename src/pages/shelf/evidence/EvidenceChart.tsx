import { scoreText } from '../detail/disposalReviewView'
import { barSegments, type EvidenceRow } from './evidenceView'

// 평가 지표별 점수 막대 그래프. 기준 점수까지는 파랑, 기준을 넘은 부분은 주황으로 쌓는다.
// 막대 값은 그래프 아래 표(반영 비중·근거)에도 있어 그래프는 보조 정보로 둔다.

const WIDTH = 320
const HEIGHT = 242
const LEFT = 38
const RIGHT = 6
const TOP = 28
const BOTTOM = 46
const PLOT_H = HEIGHT - TOP - BOTTOM

const y = (value: number) => TOP + PLOT_H * (1 - value / 100)

export default function EvidenceChart({ rows, threshold }: { rows: EvidenceRow[]; threshold: number | null }) {
  const slot = (WIDTH - LEFT - RIGHT) / rows.length
  const barWidth = Math.min(54, slot * 0.62)
  const ticks = threshold === null ? [100, 0] : [100, threshold, 0]
  const summary = rows.map((row) => `${row.name} ${scoreText(row.score)}점`).join(', ')

  return (
    <figure className="ev-chart">
      <div className="ev-legend" aria-hidden="true">
        <span><i className="ev-swatch ev-swatch--base" />{threshold === null ? '점수' : `0–${scoreText(threshold)}점`}</span>
        {threshold !== null && <span><i className="ev-swatch ev-swatch--over" />{scoreText(threshold)}점 초과</span>}
      </div>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`평가 지표별 점수: ${summary}`}>
        {threshold !== null && (
          <rect className="ev-band" x={LEFT} y={y(100)} width={WIDTH - LEFT - RIGHT} height={y(threshold) - y(100)} />
        )}
        {ticks.map((tick) => (
          <g key={tick}>
            <text className="ev-tick" x={LEFT - 8} y={y(tick) + 4} textAnchor="end">{scoreText(tick)}</text>
            <line className={tick === 0 ? 'ev-axis' : 'ev-grid'} x1={LEFT} x2={WIDTH - RIGHT} y1={y(tick)} y2={y(tick)} />
          </g>
        ))}
        {rows.map((row, index) => {
          const { base, over } = barSegments(row.score, threshold)
          const x = LEFT + slot * index + (slot - barWidth) / 2
          const center = x + barWidth / 2
          const top = y(base + over)
          return (
            <g key={row.type}>
              <rect className="ev-bar ev-bar--base" x={x} y={y(base)} width={barWidth} height={y(0) - y(base)} rx={base > 0 && over === 0 ? 4 : 0} />
              {over > 0 && <rect className="ev-bar ev-bar--over" x={x} y={top} width={barWidth} height={y(base) - top} rx={4} />}
              <text className="ev-value" x={center} y={top - 7} textAnchor="middle">{scoreText(row.score)}점</text>
              {/* 이름에 공백이 있으면(내용 유효성) 두 줄로 나눠 옆 막대 이름과 겹치지 않게 한다. */}
              <text className="ev-name" x={center} textAnchor="middle">
                {row.name.split(' ').map((word, line) => (
                  <tspan key={word} x={center} y={y(0) + 20 + line * 15}>{word}</tspan>
                ))}
              </text>
            </g>
          )
        })}
      </svg>
    </figure>
  )
}
