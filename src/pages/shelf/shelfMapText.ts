import { toDisplayDate } from '@/pages/scan/scanListView'
import type { ScanSessionResponse } from '@/types/scan/api'
import type { ShelfMapEntry, ShelfMapEvaluation, ShelfMarker, Source } from './shelfMapModel'

// 서가 배치도의 표시 문구(순수 함수). 알 수 없는 값을 0건이나 정상으로 쓰지 않는다.

export const MARKER_LABEL: Record<ShelfMarker, string> = {
  normal: '정상',
  misplaced: '오배치',
  missing: '소재불명',
  reviewRequired: '검토 필요',
  disposal: '폐기 검토',
}

/** 범례 순서 */
export const LEGEND_MARKERS: readonly ShelfMarker[] = ['normal', 'misplaced', 'missing', 'reviewRequired', 'disposal']

/** 요약 문구를 정하는 데 필요한 조회 상태 */
export interface ShelfMapStatus {
  analysis: Source<unknown>['status']
  reviews: Source<unknown>['status']
  missing: Source<unknown>['status']
  disposal: Source<unknown>['status']
  evaluation: ShelfMapEvaluation
  /** 오배치 조치 기록의 조회 상태 */
  decisions?: Source<unknown>['status']
  /** 폐기 조치의 조회 상태 */
  disposalDecisions?: Source<unknown>['status']
}

export interface SummaryItem {
  /** 있으면 해당 색의 표시를 붙인다. */
  marker?: ShelfMarker
  text: string
  /** 지도의 표시 분류가 아니지만 누르면 해당 목록을 여는 조치 완료 항목 */
  list?: 'missing' | 'disposal'
  /** 폐기 대상으로 선정한 도서의 표시 */
  tone?: 'disposalSelected'
}

/** 서가의 점검 상태. 관측이 있는 서가는 건수가 상태를 말하므로 null이다. */
function inspectionText({ inspection }: ShelfMapEntry, status: ShelfMapStatus): string | null {
  switch (inspection) {
    case 'observed':
      return null
    case 'noObservation':
      return '관측 없음'
    case 'waiting':
      return '수신 대기'
    case 'notTargeted':
      return '점검 대상 아님'
    case 'unknown':
      return status.analysis === 'loading' ? '불러오는 중' : '분석 확인 불가'
    case 'noSession':
      return '점검 이력 없음'
  }
}

/** 검토 결과나 조치 기록을 몰라 상태를 정하지 못한 관측이 있으면 알린다. */
function unconfirmedText({ counts }: ShelfMapEntry, status: ShelfMapStatus): string | null {
  if (!counts?.unconfirmed) return null
  if (status.reviews === 'loading' || status.decisions === 'loading') return '불러오는 중'
  return status.decisions === 'error' && status.reviews === 'ready' ? '조치 결과 확인 불가' : '검토 결과 확인 불가'
}

/** 건수를 알 수 없는 후보 분류. 확정 전(산출 대상 아님)은 화면 위쪽에서 알린다. */
function unknownCandidateTexts({ disposal }: ShelfMapEntry, status: ShelfMapStatus): string[] {
  const texts: string[] = []
  if ([status.missing, status.disposal, status.evaluation].includes('loading')) texts.push('불러오는 중')
  if (status.missing === 'error') texts.push(`${MARKER_LABEL.missing} 확인 불가`)
  if (disposal === null && status.disposalDecisions === 'loading') texts.push('불러오는 중')
  if (disposal === null && status.disposalDecisions === 'error') texts.push('폐기 조치 확인 불가')
  if (!disposal) {
    // 평가 현황을 모르거나 평가한 결과가 없으면 후보가 0권인지 알 수 없다.
    if (status.disposal === 'error' || status.evaluation === 'error') texts.push(`${MARKER_LABEL.disposal} 확인 불가`)
    else if (status.evaluation === 'none' || status.evaluation === 'allNotEvaluable') {
      texts.push(`${MARKER_LABEL.disposal} 미산출`)
    }
  }
  return texts
}

/** 폐기 검토 후보와 겹치는지 확인하지 못해 정상 건수를 말할 수 없으면 알린다. */
function pendingNormalText({ normal }: ShelfMapEntry): string | null {
  if (normal === 'loading') return '정상 확인 중'
  return normal === 'error' || normal === 'mismatch' ? '정상 확인 불가' : null
}

/**
 * 선택한 서가의 요약: 점검 상태와 0건이 아닌 분류의 건수. 정상은 폐기 검토 후보가 아닌 정상 관측의 건수다.
 * 알 수 없는 분류는 0건으로 읽히지 않게 짧게 알리고, 쓸 것이 없는 서가는 판정 보류다.
 */
export function shelfSummary(entry: ShelfMapEntry, status: ShelfMapStatus): SummaryItem[] {
  const counts = [
    ['normal', typeof entry.normal === 'number' ? entry.normal : 0, '권'],
    ['misplaced', entry.counts?.misplaced, '권'],
    ['reviewRequired', entry.counts?.reviewRequired, '권'],
    ['missing', entry.missing?.total, '권'],
    ['disposal', entry.disposal, '권'],
  ] as const
  const state = inspectionText(entry, status)
  const pendingNormal = pendingNormalText(entry)
  const unknown = [
    unconfirmedText(entry, status),
    ...(entry.inspection === 'noSession' ? [] : unknownCandidateTexts(entry, status)),
  ].filter((text) => text !== null)
  const items: SummaryItem[] = [
    ...(state ? [{ text: state }] : []),
    ...(pendingNormal ? [{ text: pendingNormal }] : []),
    ...counts.flatMap(([marker, count, unit]) =>
      count ? [{ marker, text: `${MARKER_LABEL[marker]} ${count}${unit}` }] : [],
    ),
    ...(entry.disposalSelected
      ? [{ text: `폐기 대상 ${entry.disposalSelected}권`, list: 'disposal' as const, tone: 'disposalSelected' as const }]
      : []),
    ...(entry.missing?.closed
      ? [{ text: `${MARKER_LABEL.missing} 조치 완료 ${entry.missing.closed}권`, list: 'missing' as const }]
      : []),
    // 이 서가에서 정상으로 관측했지만 지금은 다른 서가의 후보인 도서. 이 서가의 폐기 검토 표시나 건수에는 넣지 않는다.
    ...(entry.movedCandidates
      ? [{ text: `다른 서가 소속 ${MARKER_LABEL.disposal} ${entry.movedCandidates}권` }]
      : []),
    ...[...new Set(unknown)].filter((text) => text !== state).map((text) => ({ text })),
  ]
  return items.length > 0 ? items : [{ text: '판정 보류' }]
}

/** 지도의 서가를 읽어 주는 이름. 색 표시의 내용을 글로 담는다. */
export function shelfAccessibleName(entry: ShelfMapEntry, status: ShelfMapStatus): string {
  const markers = entry.markers.map((marker) => MARKER_LABEL[marker])
  return [`${entry.shelfCode} 서가`, ...markers, unconfirmedText(entry, status), inspectionText(entry, status)]
    .filter(Boolean)
    .join(', ')
}

/** 서가 탭에서 기준 회차를 아직 정하지 못했거나 없을 때의 날짜 자리 */
export const BASIS_DATE_TEXT = { none: '점검 이력 없음', loading: '점검 이력 확인 중', error: '점검 이력 확인 실패' } as const

/** 회차의 확정일 또는 진행 상태 */
export function latestInspectionText(session: ScanSessionResponse): string {
  if (session.status === 'COMPLETED') return `최근 점검: ${toDisplayDate(session.finalizedAt) ?? '날짜 없음'}`
  return session.status === 'REVIEW' ? '결과 수신 · 검토 중' : '결과 수신 · 점검 진행 중'
}

export function sessionDateText({ status, startedAt, finalizedAt }: ScanSessionResponse): string {
  if (status === 'COMPLETED') return `확정일: ${toDisplayDate(finalizedAt) ?? '날짜 없음'}`
  const label = status === 'REVIEW' ? '검토 중' : '결과 대기'
  const started = toDisplayDate(startedAt)
  return started ? `${label} · 시작 ${started}` : label
}
