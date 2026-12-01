import { useState, type ReactNode } from 'react'
import { SearchIcon, UserIcon } from '@/components/common/icons'
import BookSearchDialog from './BookSearchDialog'
import ShelfMapCanvas, { type PlacedShelf } from './ShelfMapCanvas'
import ShelfSummaryCard from './ShelfSummaryCard'
import { shelfShape } from './mapGeometry'
import { buildShelfMapModel, observationShelfIds, type ShelfMapModel } from './shelfMapModel'
import { LEGEND_MARKERS, MARKER_LABEL, formatFloor, shelfAccessibleName, type ShelfMapStatus } from './shelfMapText'
import { useShelfObservationSources } from './useShelfObservationSources'
import { mismatchFailures, useShelfRoundData, type MapBasis, type MapProblem, type RoundFailure } from './useShelfRoundData'
import './shelfMap.css'

export type { MapBasis, MapProblem }

interface ShelfMapViewProps {
  requestedFloor?: number
  registeredFloors?: number[]
  onFloorChange?: (floor: number | null) => void
  initialShelfId?: number | null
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
export default function ShelfMapView({ requestedFloor, registeredFloors, onFloorChange, initialShelfId = null, zone, basis, problems, detailPath }: ShelfMapViewProps) {
  const { shelvesQuery, failures, retryFailed, refetchNormalSources, shelves, ...results } = useShelfRoundData(
    zone,
    basis,
    problems,
  )
  const { analysis, reviews, missing, disposal, evaluation } = results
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

  const model = buildShelfMapModel({ shelves, ...results, observations: observed.sources })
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
  }
  const loading =
    observed.loading || [analysis, reviews, missing, disposal, evaluation].some((source) => source.status === 'loading')
  const mismatched = mismatchFailures(model.entries, (shelfIds) => {
    refetchNormalSources()
    observed.refetchShelves(shelfIds)
  })

  return (
    <>
      <FailureNotice failures={[...failures, ...observed.failures, ...mismatched]} />
      {loading && (
        <p className="shelf-map-note" role="status">
          점검 결과를 불러오는 중…
        </p>
      )}
      <RoundNotes basis={basis} model={model} />
      <ShelfMapBoard requestedFloor={requestedFloor} registeredFloors={registeredFloors} onFloorChange={onFloorChange} initialShelfId={initialShelfId} model={model} status={status} detailPath={detailPath} />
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

/** 층 선택, 범례, 위치 미등록 서가, 지도와 선택한 서가의 요약 */
function ShelfMapBoard({
  requestedFloor, registeredFloors = [], onFloorChange,
  initialShelfId,
  model,
  status,
  detailPath,
}: Pick<ShelfMapViewProps, 'requestedFloor' | 'registeredFloors' | 'onFloorChange'> & {
  initialShelfId: number | null
  model: Extract<ShelfMapModel, { kind: 'map' }>
  status: ShelfMapStatus
  detailPath: (shelfId: number) => string
}) {
  const [floor, setFloor] = useState<number | null | undefined>(undefined)
  const [selectedId, setSelectedId] = useState<number | null>(initialShelfId)

  const placed: PlacedShelf[] = []
  for (const entry of model.entries) {
    const shape = entry.shelf && shelfShape(entry.shelf)
    if (shape) placed.push({ entry, shape, label: shelfAccessibleName(entry, status) })
  }


  // 층마다 좌표를 따로 쓰므로 한 번에 한 층만 그린다. 낮은 층부터, 층 미등록은 마지막이다.
  const floors = [...new Set([...registeredFloors, ...placed.map((p) => p.entry.shelf!.floorNo)])].sort(
    (a, b) => (a ?? Number.MAX_SAFE_INTEGER) - (b ?? Number.MAX_SAFE_INTEGER),
  )
  const preferredFloor = floor !== undefined ? floor : requestedFloor !== undefined ? requestedFloor
    : model.entries.find((entry) => entry.shelfId === initialShelfId)?.shelf?.floorNo
  const currentFloor = preferredFloor !== undefined && floors.includes(preferredFloor) ? preferredFloor : floors[0]
  const unplaced = model.entries.filter((entry) => !entry.placed &&
    (!registeredFloors.length || entry.shelf?.floorNo == null || entry.shelf.floorNo === currentFloor))
  const onFloor = placed.filter((p) => p.entry.shelf!.floorNo === currentFloor)
  const selected =
    [...onFloor.map((p) => p.entry), ...unplaced].find((entry) => entry.shelfId === selectedId) ?? null
  const summary = selected && (
    <ShelfSummaryCard entry={selected} status={status} detailTo={detailPath(selected.shelfId)} />
  )

  return (
    <>
      {floors.length > 1 && (
        <div className="shelf-map-floors" role="group" aria-label="층 선택">
          {floors.map((value) => (
            <button
              key={String(value)}
              type="button"
              aria-pressed={value === currentFloor}
              onClick={() => {
                setFloor(value)
                onFloorChange?.(value)
                setSelectedId(null)
              }}
            >
              {formatFloor(value)}
            </button>
          ))}
        </div>
      )}

      <ul className="shelf-map-legend" aria-label="범례">
        {LEGEND_MARKERS.map((marker) => (
          <li key={marker}>
            <span className={`shelf-swatch shelf-swatch--${marker}`} aria-hidden="true" />
            {MARKER_LABEL[marker]}
          </li>
        ))}
        {model.entries.some((entry) => entry.inspection === 'notTargeted') && (
          <li>
            <span className="shelf-swatch shelf-swatch--inactive" aria-hidden="true" />
            대상 아님
          </li>
        )}
      </ul>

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
          {onFloor.length > 0 ? (
            <ShelfMapCanvas
              key={String(currentFloor)}
              shelves={onFloor}
              selectedId={selected?.shelfId ?? null}
              onSelect={setSelectedId}
            >
              {summary}
            </ShelfMapCanvas>
          ) : (
            <>
              <p className="shelf-map-empty">
                {model.entries.length === 0 ? '표시할 서가가 없습니다.' : '지도에 위치가 등록된 서가가 없습니다.'}
              </p>
              <div className="shelf-map-overlay">{summary}</div>
            </>
          )}
        </div>
      </div>
    </>
  )
}

export function ShelfMapActions() {
  const [searchOpen, setSearchOpen] = useState(false)
  return (
    <div className="shelf-map-actions">
      <button type="button" className="shelf-map-search" aria-label="도서 검색" aria-haspopup="dialog" onClick={() => setSearchOpen(true)}>
        <SearchIcon size={20} />
      </button>
      {searchOpen && <BookSearchDialog onClose={() => setSearchOpen(false)} />}
      <button type="button" className="pg-action" disabled aria-label="내 정보 (준비 중)">
        <UserIcon size={18} />
      </button>
    </div>
  )
}

/** 자료실 선택(또는 이름)과 기준 회차의 날짜 */
export function ShelfMapToolbar({ room, dateText }: { room: ReactNode; dateText: string }) {
  return (
    <div className="shelf-map-toolbar">
      {room}
      <p className="shelf-map-basis">{dateText}</p>
    </div>
  )
}
