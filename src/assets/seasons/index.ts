import { seoulDate } from '@/utils/seoulTime'
import spring from './spring.webp'
import springMobile from './spring-mobile.webp'
import springPreview from './spring-preview.webp?inline'
import summer from './summer.webp'
import summerMobile from './summer-mobile.webp'
import summerPreview from './summer-preview.webp?inline'
import autumn from './autumn.webp'
import autumnMobile from './autumn-mobile.webp'
import autumnPreview from './autumn-preview.webp?inline'
import winter from './winter.webp'
import winterMobile from './winter-mobile.webp'
import winterPreview from './winter-preview.webp?inline'

export const seasons = [
  { name: '봄', src: spring, mobile: springMobile, preview: springPreview },
  { name: '여름', src: summer, mobile: summerMobile, preview: summerPreview },
  { name: '가을', src: autumn, mobile: autumnMobile, preview: autumnPreview },
  { name: '겨울', src: winter, mobile: winterMobile, preview: winterPreview },
]

export function seasonIndexAt(epochMs: number) {
  const month = Number(seoulDate(epochMs).slice(5, 7))
  if (month >= 3 && month <= 5) return 0
  if (month >= 6 && month <= 8) return 1
  if (month >= 9 && month <= 11) return 2
  return 3
}
