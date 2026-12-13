import type { CaptureGeometry } from '@/api/shelfCapture'
import type { ObservationAnalysisStatus } from '@/types/scan/analysis'
import type { MockData } from './types'

// 로컬 시연의 사진·좌표는 버전 관리와 배포에서 제외한다. 사진이 없으면 기존 순서 예시를 쓴다.
type DemoGeometry = CaptureGeometry & { statuses?: Record<number, ObservationAnalysisStatus> }
export function demoCapture(sessionId: number, shelfId: number) {
  if (!import.meta.env.DEV || import.meta.env.MODE !== 'development') return null
  const files = import.meta.glob<DemoGeometry>('/fixtures.local/*.json', { import: 'default', eager: true })
  const path = '/fixtures.local/' + sessionId + '-' + shelfId
  const geometry = files[path + '.json']
  return geometry ? { geometry, src: path + '.jpg' } : null
}

// Local rehearsal only. The sample call numbers and the ordering error are synthetic.
const books = [
  ['코스모스', '칼 세이건', 2004, '443.1 세68코'],
  ['앙코르! PC 음악', '신현종', 1994, '004.75 신94앙'],
  ['아이폰 어플 개발 7일 만에 끝내기', '유도욱', 2010, '005.11 유25아'],
  ['쉽게 배우는 자료구조 with 파이썬', '문병로', 2022, '005.133 문44수'],
  ['경영계열 대학생 전공수업을 위한 파이썬', '문지효', 2026, '005.133 문78거'],
  ['오픈소스와 소프트웨어 산업, 상생의 경제학', '조쉬 러너', 2013, '325.19 러194오'],
  ['기초 미분적분학', '서춘석', 2005, '414.1 서86기'],
  ['박경리 대하소설 토지 2부 1권', '박경리', 2012, '813.6 박14토'],
  ['원미동 사람들', '양귀자', 2012, '813.6 양16원'],
  ['그대 만난 뒤 삶에 눈떴네', '레이첼 나오미', 2005, '848 나65그'],
] as const

export function addMonitorDemo(data: MockData) {
  const shelf = data.shelves.find(s => s.shelfCode === 'E-01')
  if (!shelf) return
  const sessionId = Math.max(...data.sessions.map(s => s.id)) + 1
  const createdAt = '2026-12-09T18:39:33'
  data.sessions.push({
    id: sessionId, zone: shelf.zone, sessionName: 'E-01 서가 점검', status: 'REVIEW',
    plannedStartDate: null, startedAt: createdAt, createdAt, finalizedAt: null, finalizedBy: null,
  })
  data.sessionShelves.push({ sessionId, shelfId: shelf.id, scanStatus: 'RESULT_RECEIVED' })
  const capture = demoCapture(sessionId, shelf.id)?.geometry
  const positions = new Map(capture?.spines.map((spine, index) => [spine.observationId, index + 1]))
  books.forEach(([title, author, publishedYear, callNumber], index) => {
    const bookId = data.books.length + 1
    const id = data.observations.length + 1
    const detectedOrder = positions.get(id) ?? index + 1
    const analysisStatus = capture?.statuses?.[id] ?? (index === 0 ? 'MISPLACED' : 'NORMAL')
    const unmatched = analysisStatus === 'REVIEW_REQUIRED'
    const [classificationNo, bookSymbol] = callNumber.split(' ')
    data.books.push({
      id: bookId, title, author, publishedYear, registrationNo: 'EXAMPLE-' + (index + 1),
      callNumber, classificationNo, bookSymbol, copyNumber: null, widthCm: 2.5, lifecycleStatus: 'NORMAL',
      expectedShelfId: shelf.id, currentShelfId: shelf.id, loanStatus: 'AVAILABLE',
    })
    data.observations.push({
      id, sessionId, shelfId: shelf.id, bookId: unmatched ? null : bookId, detectedOrder,
      xPositionCm: (detectedOrder - 1) * 2.5, detectedLabelRaw: callNumber, detectedTitle: title,
      detectedClassificationNo: classificationNo, detectedBookSymbol: bookSymbol, detectedCopyNumber: null,
      detectedAt: createdAt, receivedAt: createdAt, candidates: [], matchConfidence: unmatched ? null : 1,
      analysisStatus, statusReason: unmatched ? 'NO_MATCH' : null,
    })
  })
}
