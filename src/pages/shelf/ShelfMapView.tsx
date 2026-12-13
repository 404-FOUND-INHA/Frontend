import { useMonitor } from '@/monitor/useMonitor'
import { capturedShelf, usePreloadShelfCapture } from '@/monitor/useShelfCapturePreload'
import { lazy, Suspense, useState, type ReactNode } from 'react'
import { SearchIcon } from '@/components/common/icons'
import { formatRoomName } from '@/pages/scan/scanCreateForm'
import BookSearchDialog from './BookSearchDialog'
import ShelfMapCanvas, { type PlacedShelf } from './ShelfMapCanvas'
import type { PixelRoom } from './ShelfPixelCanvas'
import ShelfSummaryCard from './ShelfSummaryCard'
import { shelfShape } from './mapGeometry'
import { buildShelfMapModel, observationShelfIds, type ShelfMapModel, type ShelfMarker } from './shelfMapModel'
import { LEGEND_MARKERS, MARKER_LABEL, shelfAccessibleName, type ShelfMapStatus } from './shelfMapText'
import ShelfStatusList from './statusList/ShelfStatusList'
import { useShelfObservationSources } from './useShelfObservationSources'
import { mismatchFailures, useShelfRoundData, type MapBasis, type MapProblem, type RoundFailure } from './useShelfRoundData'
import './shelfMap.css'

export type { MapBasis, MapProblem }

const ShelfPixelCanvas = lazy(() => import('./ShelfPixelCanvas'))

interface ShelfMapViewProps {
  pixel?: boolean
  floorNo?: number | null
  selection?: { id: number | null; onSelect: (id: number | null) => void }
  zone: string
  basis: MapBasis
  problems: MapProblem[]
  /** 선택한 서가의 상세 화면 경로 */
  detailPath: (shelfId: number) => string
}

/**
 * 한 자료실의 서가 배치도. 기준 회차의 분석 결과와 후보를 조회해 서가별로 표시한다.
 * 자료실이나 기준 회차가 바뀌면 key로 새로 마운트해 선택과 확대 상태를 이어받지 않는다.
 */
export default function ShelfMapView({ floorNo, selection, zone, basis, problems, detailPath, pixel }: ShelfMapViewProps) {
  const { shelvesQuery, failures, retryFailed, refetchNormalSources, shelves, ...results } = useShelfRoundData(
    zone,
    basis,
    problems,
  )
  const { analysis, reviews, missing, disposal, evaluation, decisions, disposalDecisions } = results
  // 결과를 받은 서가는 상세에서 받아 둔 관측이 있으면 분석과 대조한다.
  const received =
    analysis.status === 'ready' ? analysis.data.shelves.filter((s) => s.scanStatus !== 'WAITING') : []
  const observed = useShelfObservationSources(
    basis.status === 'ready' ? basis.session.id : Number.NaN,
    observationShelfIds(results),
    received.map((s) => s.shelfId),
  )

  if (shelves.status !== 'ready') {
    return shelves.status === 'loading' ? (
      <p className="shelf-map-state" role="status">
        서가 배치를 불러오는 중…
      </p>
    ) : (
      <div className="shelf-map-state" role="alert">
        <p>서가 배치를 불러오지 못했습니다.</p>
        <button
          type="button"
          className="scan-detail-btn"
          disabled={shelvesQuery.isFetching}
          onClick={() => void shelvesQuery.refetch({ cancelRefetch: false })}
        >
          다시 시도
        </button>
      </div>
    )
  }

  const sources = { shelves, ...results, observations: observed.sources }
  const model = buildShelfMapModel(sources, floorNo)
  const retryAll = () => {
    retryFailed()
    observed.retryFailed()
  }
  if (model.kind === 'sessionMissing') {
    return (
      <div className="shelf-map-state" role="alert">
        <p>장서점검 회차를 찾을 수 없습니다.</p>
        <button type="button" className="scan-detail-btn" onClick={retryAll}>
          다시 시도
        </button>
      </div>
    )
  }

  const status: ShelfMapStatus = {
    analysis: analysis.status,
    reviews: reviews.status,
    missing: missing.status,
    disposal: disposal.status,
    evaluation: model.evaluation,
    decisions: decisions.status,
    disposalDecisions: disposalDecisions.status,
  }
  const loading =
    observed.loading ||
    [analysis, reviews, decisions, missing, disposal, evaluation, disposalDecisions].some(
      (source) => source.status === 'loading',
    )
  const mismatched = mismatchFailures(model.entries, (shelfIds) => {
    refetchNormalSources()
    observed.refetchShelves(shelfIds)
  })

  return (
    <>
      <FailureNotice failures={[...failures, ...observed.failures, ...mismatched]} />
      <ShelfMapBoard
        sessionId={basis.status === 'ready' ? basis.session.id : Number.NaN}
        captureShelfId={!selection && analysis.status === 'ready' ? capturedShelf(analysis.data) : undefined}
        pixelRoom={pixel ? { zone, floorNo, session: basis.status === 'ready' ? basis.session : null } : undefined}
        feedback={
          <>
            {loading && <p className="shelf-map-note" role="status">점검 결과를 불러오는 중…</p>}
            <RoundNotes basis={basis} model={model} />
          </>
        }
        selection={selection}
        model={model}
        status={status}
        detailPath={detailPath}
        statusList={(marker, onClose) => (
          <ShelfStatusList
            key={marker}
            marker={marker}
            roomName={formatRoomName({
              zone,
              floorNo: floorNo !== undefined ? floorNo : basis.status === 'ready' ? basis.session.floorNo : null,
            })}
            sessionId={basis.status === 'ready' ? basis.session.id : Number.NaN}
            sources={sources}
            floorNo={floorNo}
            model={model}
            detailPath={detailPath}
            retryRound={retryAll}
            refetchNormalSources={refetchNormalSources}
            onClose={onClose}
          />
        )}
      />
    </>
  )
}

export function FailureNotice({ failures }: { failures: RoundFailure[] }) {
  if (failures.length === 0) return null
  const labels = (stale: boolean) =>
    failures
      .filter((failure) => failure.stale === stale)
      .map((failure) => failure.label)
      .join(', ')
  const busy = failures.some((failure) => failure.busy)

  return (
    <div className="shelf-map-alert" role="alert">
      <div>
        {labels(false) && <p>불러오지 못한 정보: {labels(false)}</p>}
        {labels(true) && <p>새로 불러오지 못해 이전 결과를 표시: {labels(true)}</p>}
      </div>
      <button type="button" className="scan-detail-btn" disabled={busy} onClick={() => failures.forEach((f) => f.retry())}>
        {busy ? '불러오는 중…' : '다시 시도'}
      </button>
    </div>
  )
}

/** 회차 전체에 해당하는 안내와, 배치도에 담지 못한 후보 */
function RoundNotes({ basis, model }: { basis: MapBasis; model: Extract<ShelfMapModel, { kind: 'map' }> }) {
  const notes: string[] = []
  if (basis.status === 'none') notes.push('점검 이력이 없어 서가 배치만 표시합니다.')
  if (basis.status === 'ready' && basis.session.status !== 'COMPLETED') {
    notes.push('확정 전 회차입니다. 소재불명·폐기 검토 후보는 확정 후 산출됩니다.')
  }

  for (const key of ['missing', 'disposal'] as const) {
    const off = model.offMap[key]
    if (!off) continue
    const parts = [off.outside > 0 && `다른 서가 ${off.outside}권`, off.unassigned > 0 && `서가 미지정 ${off.unassigned}권`]
    const text = parts.filter(Boolean).join(', ')
    if (text) notes.push(`배치도 밖의 ${MARKER_LABEL[key]}: ${text}`)
  }

  if (notes.length === 0) return null
  return (
    <ul className="shelf-map-notes">
      {notes.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  )
}

/** 범례, 위치 미등록 서가, 지도와 선택한 서가의 요약 */
function ShelfMapBoard({
  sessionId,
  captureShelfId,
  pixelRoom,
  feedback,
  selection,
  model,
  status,
  detailPath,
  statusList,
}: {
  sessionId: number
  captureShelfId?: number
  pixelRoom?: PixelRoom
  feedback: ReactNode
  selection?: ShelfMapViewProps['selection']
  model: Extract<ShelfMapModel, { kind: 'map' }>
  status: ShelfMapStatus
  detailPath: (shelfId: number) => string
  /** 범례에서 고른 상태의 도서 목록 */
  statusList: (marker: ShelfMarker, onClose: () => void) => ReactNode
}) {
  const monitor = useMonitor()
  const [localId, setLocalId] = useState<number | null>(null)
  const selectedId = selection ? selection.id : localId
  const setSelectedId = selection?.onSelect ?? setLocalId
  const [listMarker, setListMarker] = useState<ShelfMarker | null>(null)

  const placed: PlacedShelf[] = []
  for (const entry of model.entries) {
    const shape = entry.shelf && shelfShape(entry.shelf)
    if (shape) placed.push({ entry, shape, label: shelfAccessibleName(entry, status) })
  }

  const unplaced = model.entries.filter((entry) => !entry.placed)
  const selected = model.entries.find((entry) => entry.shelfId === selectedId)
  usePreloadShelfCapture(sessionId, selectedId === null ? captureShelfId
    : selected?.inspection === 'observed' ? selected.shelfId : undefined)
  const summary = selected && (
    <ShelfSummaryCard entry={selected} status={status} detailTo={detailPath(selected.shelfId)} />
  )
  const canvasProps = { shelves: placed, selectedId: selected?.shelfId ?? null, onSelect: setSelectedId }

  const legend = (
    <ul className="shelf-map-legend" aria-label="범례">
      {LEGEND_MARKERS.map((marker) => (
        <li key={marker}>
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={listMarker === marker}
            aria-label={`${MARKER_LABEL[marker]} 도서 목록`}
            onClick={() => setListMarker(listMarker === marker ? null : marker)}
          >
            <span className={`shelf-swatch shelf-swatch--${marker}`} aria-hidden="true" />
            {MARKER_LABEL[marker]}
          </button>
        </li>
      ))}
      {model.entries.some((entry) => entry.inspection === 'notTargeted') && (
        <li>
          <span className="shelf-swatch shelf-swatch--inactive" aria-hidden="true" />
          대상 아님
        </li>
      )}
    </ul>
  )

  return (
    <div className="shelf-map-board">
      {monitor ? (
        <div className="shelf-map-context">
          {legend}
          <div className="shelf-map-feedback" aria-live="polite">{feedback}</div>
        </div>
      ) : (
        <>{feedback}{legend}</>
      )}

      {unplaced.length > 0 && (
        <div className="shelf-map-unplaced" role="group" aria-label="위치 미등록 서가">
          <span>위치 미등록</span>
          {unplaced.map((entry) => (
            <button
              key={entry.shelfId}
              type="button"
              aria-pressed={entry.shelfId === selectedId}
              aria-label={shelfAccessibleName(entry, status)}
              data-markers={entry.markers.join(' ')}
              onClick={() => setSelectedId(entry.shelfId === selectedId ? null : entry.shelfId)}
            >
              {entry.shelfCode}
              {entry.markers.map((marker) => (
                <span key={marker} className={`shelf-swatch shelf-swatch--${marker}`} aria-hidden="true" />
              ))}
            </button>
          ))}
        </div>
      )}

      <div className="shelf-map-area">
        <div className="shelf-map-card">
          {placed.length > 0 && pixelRoom ? (
            <Suspense fallback={<p className="shelf-map-state" role="status">픽셀 뷰를 불러오는 중…</p>}>
              <ShelfPixelCanvas {...canvasProps} {...pixelRoom}>{!monitor && summary}</ShelfPixelCanvas>
            </Suspense>
          ) : placed.length > 0 ? (
            <ShelfMapCanvas {...canvasProps}>{!monitor && summary}</ShelfMapCanvas>
          ) : (
            <>
              <p className="shelf-map-empty">
                {model.entries.length === 0 ? '표시할 서가가 없습니다.' : '지도에 위치가 등록된 서가가 없습니다.'}
              </p>
              <div className="shelf-map-overlay">{!monitor && summary}</div>
            </>
          )}
        </div>
        {monitor && model.entries.length > 0 && (
          <aside className="room-shelves">
            <h2>자료실 서가 <span>{model.entries.length}개</span></h2>
            <div className="room-index">
              {model.entries.map((entry) => (
                <button key={entry.shelfId} type="button" aria-pressed={entry.shelfId === selectedId}
                  aria-label={shelfAccessibleName(entry, status)}
                  onClick={() => setSelectedId(entry.shelfId === selectedId ? null : entry.shelfId)}>
                  <strong>{entry.shelfCode}</strong>
                  <span>
                    {entry.markers.map((marker) => (
                      <i key={marker} className={`shelf-swatch shelf-swatch--${marker}`} title={MARKER_LABEL[marker]} />
                    ))}
                  </span>
                </button>
              ))}
            </div>
            {summary}
          </aside>
        )}
      </div>
      {listMarker && statusList(listMarker, () => setListMarker(null))}
    </div>
  )
}

/** 배치도 헤더 우측: 도서 검색. 내 정보 버튼은 공통 헤더가 붙인다. */
export function ShelfMapActions() {
  const [searchOpen, setSearchOpen] = useState(false)
  return (
    <>
      <button type="button" className="shelf-map-search" aria-label="도서 검색" aria-haspopup="dialog" onClick={() => setSearchOpen(true)}>
        <SearchIcon size={20} />
      </button>
      {searchOpen && <BookSearchDialog onClose={() => setSearchOpen(false)} />}
    </>
  )
}

/** 자료실 선택(또는 이름)과 기준 회차의 날짜 */
export function ShelfMapToolbar({ room, dateText, viewSwitch }: { room: ReactNode; dateText: string; viewSwitch?: ReactNode }) {
  return (
    <div className="shelf-map-toolbar">
      {room}
      <p className="shelf-map-basis">{dateText}</p>
      {viewSwitch}
    </div>
  )
}
