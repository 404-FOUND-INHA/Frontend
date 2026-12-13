const percent = new Intl.NumberFormat('ko-KR', { style: 'percent', maximumFractionDigits: 1 })

/** 관측이 없거나 합계가 맞지 않을 때는 원래 권수만 표시한다. */
export function countShares(counts: readonly number[], total: number): string[] | null {
  if (total <= 0 || counts.some(value => value < 0) || counts.reduce((sum, count) => sum + count, 0) !== total) return null
  return counts.map(count => {
    const fraction = count / total
    if (count > 0 && fraction < 0.001) return '<0.1%'
    if (count < total && fraction > 0.999) return '>99.9%'
    return percent.format(fraction)
  })
}
