import type { MockData } from './types'

/** 로컬 배치도 예시. 서가 상세와 지도에서 동일한 점검 결과를 읽도록 원본 데이터에 추가한다. */
export function addMapDemo(data: MockData) {
  addRoom(data, 'vertical')
  addRoom(data, 'horizontal')
}

function addRoom(data: MockData, orientation: 'vertical' | 'horizontal') {
  const horizontal = orientation === 'horizontal'
  const zone = horizontal ? '가로형 예시자료실' : '예시자료실'
  const prefix = horizontal ? 'DEMO-H-' : 'DEMO-'
  const sessionId = Math.max(...data.sessions.map((s) => s.id)) + 1
  const firstShelf = Math.max(...data.shelves.map((s) => s.id)) + 1
  const createdAt = '2026-06-20T09:00:00'
  const finalizedAt = '2026-06-20T17:30:00'
  data.sessions.push({
    id: sessionId, zone, sessionName: zone + ' 점검', status: 'COMPLETED',
    plannedStartDate: null, startedAt: createdAt, createdAt, finalizedAt, finalizedBy: data.users[0].id,
  })
  for (let n = 1; n <= 10; n++) {
    const shelfId = firstShelf + n - 1
    const shelfCode = (horizontal ? 'H-' : 'R-') + String(n).padStart(2, '0')
    data.shelves.push({
      id: shelfId, shelfCode, zone, floorNo: 3, active: true, displayOrder: n,
      mapX: horizontal ? 60 + ((n - 1) % 2) * 120 : 30 + ((n - 1) % 5) * 60,
      mapY: horizontal ? 30 + Math.floor((n - 1) / 2) * 72 : n <= 5 ? 60 : 180,
      widthCm: 94, depthCm: 26, rotationDegree: horizontal ? 0 : 90,
    })
    data.sessionShelves.push({ sessionId, shelfId, scanStatus: 'RESULT_RECEIVED' })
    const misplaced = [2, 5, 9].includes(n)
    const disposal = [4, 6].includes(n)
    const bookId = data.books.length + 1
    data.books.push({
      id: bookId, title: shelfCode + ' 예시 도서', registrationNo: prefix + n,
      callNumber: '005.1 예' + n, copyNumber: null, widthCm: 2, lifecycleStatus: 'NORMAL',
      expectedShelfId: misplaced ? firstShelf : shelfId, currentShelfId: shelfId, loanStatus: 'AVAILABLE',
    })
    data.observations.push({
      id: data.observations.length + 1, sessionId, shelfId, bookId, detectedOrder: 1, xPositionCm: 0,
      detectedLabelRaw: null, detectedTitle: null, detectedClassificationNo: null, detectedBookSymbol: null,
      detectedCopyNumber: null, detectedAt: createdAt, receivedAt: createdAt, candidates: [], matchConfidence: 1,
      analysisStatus: misplaced ? 'MISPLACED' : 'NORMAL', statusReason: misplaced ? 'WRONG_SHELF' : null,
    })
    data.evaluations.push({
      id: data.evaluations.length + 1, sessionId, bookId, profileVersion: 'default', evaluatedAt: finalizedAt,
      candidateStatus: disposal ? 'DISPOSAL_REVIEW' : 'KEEP', finalScore: disposal ? 78 : 25,
    })
    if ([2, 6, 8].includes(n)) {
      const id = data.books.length + 1
      data.books.push({
        ...data.books[data.books.length - 1], id, title: shelfCode + ' 소재불명 예시 도서',
        registrationNo: prefix + 'M-' + n, callNumber: '005.2 예' + n, expectedShelfId: shelfId, currentShelfId: null,
      })
      data.missingCandidates.push({
        id: data.missingCandidates.length + 1, sessionId, bookId: id, expectedShelfId: shelfId,
        consecutiveMissingCount: 1, status: 'PENDING', reviewedBy: null, reviewedAt: null, note: null, createdAt: finalizedAt,
      })
    }
  }
}
