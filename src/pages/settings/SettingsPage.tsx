import { useState, type CSSProperties, type ReactNode } from 'react'
import Page from '@/components/common/Page'
import {
  CheckCircleIcon,
  CheckIcon,
  EqualsIcon,
  LockIcon,
  PlusIcon,
  RotateCcwIcon,
  TrendingDownIcon,
  TrendingUpIcon,
} from '@/components/common/icons'
import { useMe } from '@/hooks/auth/useMe'
import { useEvaluationPreview } from '@/hooks/evaluation/useEvaluationPreview'
import { useEvaluationSettings } from '@/hooks/evaluation/useEvaluationSettings'
import { useUpdateEvaluationSettings } from '@/hooks/evaluation/useUpdateEvaluationSettings'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { CRITERION_TYPES, type CriterionType, type EvaluationSettingsResponse } from '@/types/evaluation/settings'
import SettingsSaveDialog from './SettingsSaveDialog'
import BookRegistrationDialog from './BookRegistrationDialog'
import {
  BOOK_CATEGORIES,
  CRITERION_LABEL,
  DEFAULT_DRAFT,
  STRENGTH_PER_POINT,
  categoryName,
  changedCategories,
  diffScores,
  formatConfiguredDate,
  formatNumber,
  parseCategoryStrengths,
  previewDeltaText,
  saveErrorText,
  toDraft,
  toRequest,
  strengthsFromWeights,
  weightsFromStrengths,
  type CategoryCode,
  type CategoryStrengths,
  type ScoreControls,
} from './settingsView'
import './settings.css'

/** 채워진 비율을 CSS 변수로 넘겨 트랙 앞부분을 칠한다. */
const fill = (value: number): CSSProperties => ({ '--fill': `${value}%` }) as CSSProperties

function SettingsFrame({ footer, children }: { footer?: ReactNode; children: ReactNode }) {
  return (
    <Page title="설정" tone="gray" footer={footer}>
      {children}
    </Page>
  )
}

// 폐기 검토 후보 기준 설정. 편집 중인 값(edits)이 없으면 서버 값을 그대로 보여 준다.
export default function SettingsPage() {
  const settingsQuery = useEvaluationSettings()

  if (settingsQuery.data) return <SettingsEditor settings={settingsQuery.data} />

  return (
    <SettingsFrame>
      {settingsQuery.isError ? (
        <div className="st-state">
          <p>기준 설정을 불러오지 못했습니다</p>
          <button type="button" className="st-retry" disabled={settingsQuery.isFetching} onClick={() => void settingsQuery.refetch()}>
            {settingsQuery.isFetching ? '불러오는 중…' : '다시 시도'}
          </button>
        </div>
      ) : (
        <p className="st-state">불러오는 중…</p>
      )}
    </SettingsFrame>
  )
}

const PREVIEW_DEBOUNCE_MS = 250

// 서버에는 정규화한 비율만 저장되므로, 같은 설정을 다시 열 때 사용할 원래 점수를 브라우저에 보관한다.
const SCORE_KEY = 'libsync:evaluation-weight-scores'
interface SavedScores {
  version: string | null
  configuredAt: string | null
  strengths: ScoreControls['strengths']
}

function readSavedScores(): SavedScores | null {
  try {
    const item = JSON.parse(localStorage.getItem(SCORE_KEY) ?? 'null')
    if (item?.strengths && CRITERION_TYPES.every((type) => {
      const score = item.strengths[type]
      return Number.isFinite(score) && score >= 0 && score <= 100
    })) return item
  } catch { /* 저장소가 없거나 손상된 경우 서버 비율을 사용한다. */ }
  return null
}

// 분류별 세부 가중치. Backend에 아직 없어 이 브라우저에만 보관하고, 종합 평가에는 전체 공통 가중치가 쓰인다.
const CATEGORY_KEY = 'libsync:category-weight-scores'

function readCategoryStrengths(): CategoryStrengths {
  try {
    return parseCategoryStrengths(JSON.parse(localStorage.getItem(CATEGORY_KEY) ?? 'null'))
  } catch {
    return {}
  }
}

function SettingsEditor({ settings }: { settings: EvaluationSettingsResponse }) {
  const saved = toDraft(settings)
  const [savedScores, setSavedScores] = useState(readSavedScores)
  const [edits, setEdits] = useState<ScoreControls | null>(null)
  const [savedCategories, setSavedCategories] = useState(readCategoryStrengths)
  const [categoryEdits, setCategoryEdits] = useState<CategoryStrengths | null>(null)
  /** 편집 중인 분류. null 이면 전체 공통 */
  const [category, setCategory] = useState<CategoryCode | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [registerOpen, setRegisterOpen] = useState(false)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)
  const mutation = useUpdateEvaluationSettings()
  // 근로생은 기준을 볼 수만 있다(저장은 사서 전용). 역할을 모르면(조회 중·실패) 편집을 막지 않고 저장 시 Backend가 판단한다.
  // 역할 확인이 늦게 끝나 읽기 전용이 되면, 그 전에 바꾼 값과 열린 저장 모달은 쓰지 않는다.
  const role = useMe().data?.role
  const readOnly = role === 'STUDENT_WORKER'

  const cachedWeights = savedScores && weightsFromStrengths(savedScores.strengths)
  const savedControls = {
    threshold: saved.threshold,
    strengths: savedScores && savedScores.version === settings.profileVersion && savedScores.configuredAt === settings.configuredAt &&
      cachedWeights && CRITERION_TYPES.every((type) => cachedWeights[type] === saved.weights[type])
      ? savedScores.strengths : strengthsFromWeights(saved.weights),
  }
  const controls = !readOnly && edits ? edits : savedControls
  const draft = { threshold: controls.threshold, weights: weightsFromStrengths(controls.strengths) }
  const changes = diffScores(savedControls, controls)
  const categories = !readOnly && categoryEdits ? categoryEdits : savedCategories
  const categoryChanges = changedCategories(savedCategories, categories)
  const commonDirty = changes.threshold !== null || changes.weights.length > 0
  const dirty = commonDirty || categoryChanges.length > 0
  /** 지금 화면의 가중치: 분류를 골랐고 그 분류를 따로 정했으면 분류 값, 아니면 전체 공통 값 */
  const override = category ? categories[category] : undefined
  const shownStrengths = override ?? controls.strengths
  const weightsLocked = readOnly || (category !== null && !override)
  const allMinimum = CRITERION_TYPES.every((type) => shownStrengths[type] === 0)
  const atDefault = controls.threshold === DEFAULT_DRAFT.threshold && CRITERION_TYPES.every((type) => controls.strengths[type] === 50)
    && Object.keys(categories).length === 0
  const draftRequest = toRequest(draft)
  const debounced = useDebouncedValue(draftRequest, JSON.stringify(draftRequest), PREVIEW_DEBOUNCE_MS)
  const previewQuery = useEvaluationPreview(debounced.value, settings.profileVersion)
  // 지금 기준의 결과일 때만 숫자를 보여 준다(이전 기준의 결과는 계산 중으로 본다).
  const previewSettled =
    debounced.key === JSON.stringify(draftRequest) && previewQuery.data !== undefined && !previewQuery.isPlaceholderData
  const preview =
    previewSettled && previewQuery.data.sessionId !== null
      ? { current: previewQuery.data.current.disposalReview, next: previewQuery.data.preview.disposalReview }
      : null

  const update = (threshold: number, strengths: ScoreControls['strengths']) => {
    setEdits({ threshold, strengths })
    setSavedNotice(null)
  }
  const setThreshold = (threshold: number) => update(threshold, controls.strengths)
  const setCategories = (next: CategoryStrengths) => {
    setCategoryEdits(next)
    setSavedNotice(null)
  }
  const setStrength = (type: CriterionType, value: number) => {
    if (category && override) setCategories({ ...categories, [category]: { ...override, [type]: value } })
    else update(controls.threshold, { ...controls.strengths, [type]: value })
  }
  /** 분류를 따로 정하기 시작하면 지금의 공통 값에서 출발하고, 공통으로 되돌리면 분류 값을 지운다. */
  const setUseCommon = (code: CategoryCode, useCommon: boolean) => {
    const next = { ...categories }
    if (useCommon) delete next[code]
    else next[code] = { ...controls.strengths }
    setCategories(next)
  }
  const resetToDefault = () => {
    update(DEFAULT_DRAFT.threshold, strengthsFromWeights(DEFAULT_DRAFT.weights))
    setCategoryEdits({})
  }
  const persistCategories = () => {
    setSavedCategories(categories)
    setCategoryEdits(null)
    try { localStorage.setItem(CATEGORY_KEY, JSON.stringify(categories)) } catch { /* 현재 화면에서는 값을 유지한다. */ }
  }

  const openDialog = () => {
    mutation.reset()
    setDialogOpen(true)
  }
  const confirmSave = () => {
    if (mutation.isPending || readOnly) return
    // 분류별 가중치만 바꿨으면 Backend에 보낼 것이 없다.
    if (!commonDirty) {
      persistCategories()
      setDialogOpen(false)
      setSavedNotice('분류별 가중치를 저장했습니다.')
      return
    }
    mutation.mutate(draftRequest, {
      onSuccess: (response) => {
        const scores = { version: response.profileVersion, configuredAt: response.configuredAt, strengths: controls.strengths }
        setSavedScores(scores)
        try { localStorage.setItem(SCORE_KEY, JSON.stringify(scores)) } catch { /* 현재 화면에서는 점수를 유지한다. */ }
        setEdits(null)
        persistCategories()
        setDialogOpen(false)
        setSavedNotice(`기준을 저장했습니다 (${response.profileVersion}). 이후 실행하는 종합 평가부터 적용됩니다.`)
      },
    })
  }

  const configuredDate = formatConfiguredDate(settings.configuredAt)

  const footer = (
    <div className="st-actions">
      <button type="button" className="st-btn st-btn--ghost" disabled={atDefault} onClick={resetToDefault}>
        <RotateCcwIcon size={16} />
        기본값
      </button>
      <button type="button" className="st-btn st-btn--primary" disabled={!dirty || mutation.isPending} onClick={openDialog}>
        <CheckIcon size={16} />
        {mutation.isPending ? '저장 중…' : '저장'}
      </button>
    </div>
  )

  return (
    <SettingsFrame footer={readOnly ? undefined : footer}>
      <div className="st">
        <p className="st-meta">
          {settings.isDefault ? '저장된 기준이 없어 기본값을 사용 중입니다' : `적용 중인 기준 ${settings.profileVersion} · ${configuredDate ?? '-'} 저장`}
        </p>
        {readOnly && (
          <p className="st-notice st-notice--info" role="status">
            <LockIcon size={16} />
            근로 학생은 기준을 볼 수만 있어요. 변경은 사서 권한이 필요해요.
          </p>
        )}

        {savedNotice && (
          <p className="st-notice" role="status">
            <CheckCircleIcon size={16} />
            {savedNotice}
          </p>
        )}

        <section className="st-card" aria-labelledby="st-threshold-title">
          <div className="st-card-head">
            <h2 id="st-threshold-title" className="st-card-title">
              기준 점수
            </h2>
            <span className="st-value-chip">
              <strong>{formatNumber(draft.threshold)}</strong> 점
            </span>
          </div>
          {/* 슬라이더는 1점 단위로 움직인다. 조회한 값이 소수(예: 62.5)이면 손잡이만 가까운 눈금에 놓이고, 건드리기 전까지 값은 그대로다. */}
          <input
            type="range"
            className="st-range"
            min={0}
            max={100}
            step={1}
            value={draft.threshold}
            style={fill(draft.threshold)}
            aria-labelledby="st-threshold-title"
            aria-valuetext={`${formatNumber(draft.threshold)}점`}
            disabled={readOnly}
            onChange={(e) => setThreshold(Number(e.target.value))}
          />
          <div className="st-scale" aria-hidden="true">
            <span>0점 (완화)</span>
            <span>50점 (보통)</span>
            <span>100점 (엄격)</span>
          </div>
          <p className="st-help">종합 점수가 기준 점수 이상인 도서를 폐기 검토 후보로 선정합니다.</p>
        </section>

        <section className="st-card" aria-labelledby="st-weights-title">
          <div className="st-card-head">
            <h2 id="st-weights-title" className="st-card-title">
              세부 가중치
            </h2>
          </div>
          <div className="st-categories" role="group" aria-label="도서 분류">
            {[null, ...BOOK_CATEGORIES.map((c) => c.code)].map((code) => (
              <button
                key={code ?? 'all'}
                type="button"
                className={code === category ? 'st-category st-category--on' : 'st-category'}
                aria-pressed={code === category}
                onClick={() => setCategory(code)}
              >
                {code ? categoryName(code) : '전체 공통'}
                {code && categories[code] && <span className="st-category-dot" aria-label="따로 설정함" />}
              </button>
            ))}
          </div>
          {category ? (
            <label className="st-common-toggle">
              <input
                type="checkbox"
                checked={!override}
                disabled={readOnly}
                onChange={(e) => setUseCommon(category, e.target.checked)}
              />
              <span>
                <strong>전체 공통 가중치 사용</strong>
                <small>{override ? `${categoryName(category)} 분류에만 아래 가중치를 적용합니다.` : '끄면 이 분류만 따로 정할 수 있어요.'}</small>
              </span>
            </label>
          ) : (
            <p className="st-help">
              분류를 따로 정하지 않은 도서에 적용합니다.
              {Object.keys(categories).length > 0 && ` 따로 정한 분류 ${Object.keys(categories).length}개는 제외됩니다.`}
            </p>
          )}
          {allMinimum && <p className="st-help" role="status">모든 축이 0점이면 같은 가중치를 적용합니다.</p>}
          <ul className="st-weights">
            {CRITERION_TYPES.map((type) => {
              const { name, hint } = CRITERION_LABEL[type]
              const id = `st-weight-${type}`
              const strength = shownStrengths[type]
              const points = strength / STRENGTH_PER_POINT
              return (
                <li key={type} className="st-weight">
                  <div className="st-weight-head">
                    <label htmlFor={id} className="st-weight-name">
                      {name} <span className="st-weight-hint">({hint})</span>
                    </label>
                    <span className="st-weight-value">
                      <strong>{formatNumber(points)}</strong>점
                    </span>
                  </div>
                  <input
                    id={id}
                    type="range"
                    className="st-range st-range--thin"
                    min={0}
                    max={10}
                    step={1}
                    value={points}
                    style={fill(strength)}
                    aria-valuetext={`${formatNumber(points)}점`}
                    disabled={weightsLocked}
                    onChange={(e) => setStrength(type, Number(e.target.value) * STRENGTH_PER_POINT)}
                  />
                  <div className="st-scale st-weight-scale" aria-hidden="true">
                    <span>0점</span><span>5점 (기본)</span><span>10점</span>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>

        <PreviewCard
          zone={previewSettled ? previewQuery.data.zone : null}
          preview={preview}
          noSession={previewSettled && previewQuery.data.sessionId === null}
          error={previewQuery.isError && !previewQuery.isFetching}
          retrying={previewQuery.isFetching}
          onRetry={() => void previewQuery.refetch()}
        />

        {role === 'LIBRARIAN' && (
          <>
            <button type="button" className="st-btn st-btn--ghost" onClick={() => setRegisterOpen(true)}>
              <PlusIcon size={18} />새 도서 추가
            </button>
            {registerOpen && <BookRegistrationDialog onClose={() => setRegisterOpen(false)} />}
          </>
        )}

        {dialogOpen && !readOnly && (
          <SettingsSaveDialog
            changes={changes}
            categoryChanges={categoryChanges.map(categoryName)}
            preview={preview}
            previewUnavailable={
              previewSettled && previewQuery.data.sessionId === null
                ? '종합 평가 회차 없음'
                : previewQuery.isError && !previewQuery.isFetching
                  ? '불러오지 못함'
                  : null
            }
            pending={mutation.isPending}
            errorText={mutation.isError ? saveErrorText(mutation.error, navigator.onLine) : null}
            onCancel={() => setDialogOpen(false)}
            onConfirm={confirmSave}
          />
        )}
      </div>
    </SettingsFrame>
  )
}

interface PreviewCardProps {
  zone: string | null
  preview: { current: number; next: number } | null
  /** 종합 평가를 실행한 회차가 없다 */
  noSession: boolean
  error: boolean
  retrying: boolean
  onRetry: () => void
}

function PreviewCard({ zone, preview, noSession, error, retrying, onRetry }: PreviewCardProps) {
  const title = zone ? `예상 폐기 후보 (${zone})` : '예상 폐기 후보'

  if (error || !preview) {
    return (
      <section className="st-card st-preview" aria-label={title}>
        <h2 className="st-preview-title">{title}</h2>
        {noSession ? (
          <p className="st-preview-muted">종합 평가를 실행한 회차가 없어 미리볼 수 없습니다.</p>
        ) : error ? (
          <div className="st-preview-row">
            <span className="st-preview-muted">예상 영향을 불러오지 못했습니다</span>
            <button type="button" className="st-retry" disabled={retrying} onClick={onRetry}>
              {retrying ? '불러오는 중…' : '다시 시도'}
            </button>
          </div>
        ) : (
          <p className="st-preview-muted">계산 중…</p>
        )}
      </section>
    )
  }

  const delta = preview.next - preview.current
  const Icon = delta === 0 ? EqualsIcon : delta > 0 ? TrendingUpIcon : TrendingDownIcon
  return (
    <section className="st-card st-preview" aria-label={title}>
      <div className="st-preview-row">
        <div>
          <h2 className="st-preview-title">{title}</h2>
          <p className="st-preview-count" aria-live="polite">
            <strong>{preview.next}권</strong>{' '}
            <span className={delta === 0 ? 'st-preview-delta' : 'st-preview-delta st-preview-delta--changed'}>
              {delta === 0 ? previewDeltaText(preview.current, preview.next) : `현재 ${preview.current}권 대비 ${previewDeltaText(preview.current, preview.next)}`}
            </span>
          </p>
        </div>
        <span className={delta === 0 ? 'st-preview-icon' : 'st-preview-icon st-preview-icon--changed'} aria-hidden="true">
          <Icon size={22} />
        </span>
      </div>
    </section>
  )
}
