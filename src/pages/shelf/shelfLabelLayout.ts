const PAD = 6
const GAP = 3

// 글꼴마다 다른 글자 폭을 근사하고 실제 렌더링 폭은 SVG textLength로 제한한다.
function units(char: string) {
  if (char === '-') return 0.4
  if (/[0-9]/.test(char)) return 0.58
  return /[A-Za-z]/.test(char) && !/[MWmw]/.test(char) ? 0.68 : 1
}

function lengthInEm(text: string[]) {
  return text.reduce((sum, c) => sum + units(c), 0)
}

function fitCode(chars: string[], space: number, maxFont: number) {
  const fontSize = Math.min(maxFont, Math.max(10, Math.floor(space / lengthInEm(chars))))
  // 앞쪽 문자와 끝 번호를 함께 남긴다.
  let shown = chars
  for (let n = chars.length - 1; n >= 0 && lengthInEm(shown) * fontSize > space; n--) {
    const end = Math.ceil(n / 2)
    shown = [...chars.slice(0, n - end), '…', ...chars.slice(chars.length - end)]
  }
  return { text: shown.join(''), fontSize, textLength: Math.min(space, lengthInEm(shown) * fontSize) }
}

export function shelfLabelLayout(code: string, width: number, height: number, count: number) {
  const wide = width > height * 1.8
  const vertical = height > width * 1.8
  const short = Math.min(width, height)
  const pad = Math.min(PAD, short * 0.2)
  const across = wide ? width : height
  const cross = wide ? height : width
  // 상태 표시가 서가 중앙의 이름을 밀어내지 않도록 양쪽에 같은 공간을 확보한다.
  const maxBand = Math.max(10, (across - 42) / 2 - pad - GAP)
  const roomX = wide ? maxBand : width - 2 * pad
  const roomY = wide ? height - 2 * pad : maxBand
  const wrap = count > 2 && roomX < count * 7 + (count - 1) * GAP
  const columns = wrap ? 2 : Math.max(1, count)
  const rows = wrap ? 2 : 1
  const gap = wrap ? 2 : GAP
  const mark = Math.max(0, Math.min(10, (roomX + gap) / columns - gap, (roomY + gap) / rows - gap))
  const groupWidth = columns * (mark + gap) - gap
  const groupHeight = rows * (mark + gap) - gap
  const left = vertical ? -groupWidth / 2 : -width / 2 + pad
  const top = wide ? -groupHeight / 2 : -height / 2 + pad
  const reserve = count ? (wide ? groupWidth : groupHeight) + GAP : 0
  const along = Math.max(1, across - 2 * (pad + reserve))
  const upright = Math.max(1, width - 2 * pad)
  const chars = Array.from(code)
  const rotate = vertical && along > upright && lengthInEm(chars) * 10 > upright
  const textHeight = wide || rotate ? cross - 2 * pad : along
  const label = fitCode(chars, wide || rotate ? along : upright, Math.min(15, Math.max(1, textHeight * 0.8)))
  return { ...label, rotate, wide, left, top, columns, mark, gap, pad }
}
