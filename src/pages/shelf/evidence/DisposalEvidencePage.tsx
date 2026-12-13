import { lazy, Suspense } from 'react'
import { useParams } from 'react-router-dom'
import Page from '@/components/common/Page'
import { isApiError, ERROR_CODE } from '@/api/ApiError'
import { useBookEvaluation } from '@/hooks/disposal/useDisposalReview'
import { useEvaluationSettings } from '@/hooks/evaluation/useEvaluationSettings'
import { useBack } from '@/pages/me/useBack'
import type { EvaluationDetailResponse } from '@/types/evaluation/detail'
import { scoreText, thresholdOf } from '../detail/disposalReviewView'
import {
  STATUS_LABEL,
  basisText,
  evidenceRows,
  marginText,
  placeText,
  weightText,
} from './evidenceView'
import './disposalEvidence.css'

const EvidenceChart = lazy(() => import('./EvidenceChart'))

/** 주소의 숫자 ID. 숫자가 아니면 NaN이라 조회하지 않는다. */
const toId = (value: string | undefined) => (value && /^\d+$/.test(value) ? Number(value) : Number.NaN)

/** 폐기 후보 세부 근거: 종합 점수와 평가 지표별 점수·반영 비중·평가 근거. 서가 상세의 "세부 근거"에서 들어온다. */
export default function DisposalEvidencePage({ catalog = false }: { catalog?: boolean }) {
  const params = useParams()
  const sessionId = toId(params.sessionId)
  const bookId = toId(params.bookId)
  const back = useBack(catalog ? (Number.isFinite(bookId) ? `/books/${bookId}` : '/books') : '/shelf')
  const evaluation = useBookEvaluation(sessionId, bookId)
  const settings = useEvaluationSettings()

  return (
    <Page title={catalog ? '가치평가 상세' : '폐기 후보 세부 근거'} onBack={back}>
      <div className="ev">
        {evaluation.data ? (
          <Evidence detail={evaluation.data} threshold={thresholdOf(evaluation.data.composite, settings.data)} />
        ) : Number.isNaN(sessionId) || Number.isNaN(bookId) ? (
          <p className="ev-state" role="alert">잘못된 주소입니다.</p>
        ) : evaluation.isError ? (
          <div className="ev-state" role="alert">
            <p>
              {isApiError(evaluation.error) && evaluation.error.code === ERROR_CODE.EVALUATION_NOT_FOUND
                ? '종합 평가 결과를 찾을 수 없습니다.'
                : '세부 근거를 불러오지 못했습니다.'}
            </p>
            <button type="button" disabled={evaluation.isFetching} onClick={() => void evaluation.refetch()}>
              {evaluation.isFetching ? '불러오는 중…' : '다시 시도'}
            </button>
          </div>
        ) : (
          <p className="ev-state" role="status">불러오는 중…</p>
        )}
      </div>
    </Page>
  )
}

function Evidence({ detail, threshold }: { detail: EvaluationDetailResponse; threshold: number | null }) {
  const { book, composite } = detail
  const rows = evidenceRows(detail)
  const summary = rows.map(row => `${row.name} ${scoreText(row.score)}점`).join(', ')
  const place = placeText(detail.shelf)
  const margin = composite.finalScore === null ? null : marginText(composite.finalScore, threshold)
  const over = composite.finalScore !== null && threshold !== null && composite.finalScore >= threshold
  const candidate = composite.candidateStatus === 'DISPOSAL_REVIEW'

  return (
    <>
      <section className="ev-card" aria-label="도서 정보와 종합 점수">
        <div className="ev-top">
          <span className={candidate ? 'ev-badge' : 'ev-badge ev-badge--plain'}>
            <i aria-hidden="true" />
            {STATUS_LABEL[composite.candidateStatus]}
          </span>
          {place && <span className="ev-place">{place}</span>}
        </div>
        <h2 className="ev-title">{book.title}</h2>
        <p className="ev-meta">
          <span>청구기호: <strong>{book.callNumber}</strong></span>
          <span>등록번호: <strong>{book.registrationNo}</strong></span>
          {book.copyNumber && <span>복본: <strong className="ev-copy">{book.copyNumber}</strong></span>}
        </p>
        <div className="ev-total">
          <div>
            <p className="ev-total-label">종합 AI 폐기 점수</p>
            {margin && <p className={over ? 'ev-margin ev-margin--over' : 'ev-margin'}>{margin}</p>}
          </div>
          <p className="ev-total-score">
            {composite.finalScore === null ? (
              <strong className="ev-total-none">평가 불가</strong>
            ) : (
              <>
                <strong>{scoreText(composite.finalScore)}</strong> / 100점
              </>
            )}
          </p>
        </div>
      </section>

      <section className="ev-card" aria-labelledby="ev-chart-title">
        <div className="ev-chart-head">
          <h2 id="ev-chart-title">{rows.length > 0 ? `${rows.length}대 ` : ''}평가 지표별 점수</h2>
          <span className="ev-chip">가중합산</span>
        </div>
        {composite.reason?.includes('- 물리적 상태 ') && (
          <p className="ev-sub">종합 점수는 평가 당시 기준이며, 아래에는 현재 사용하는 지표만 표시합니다.</p>
        )}
        {rows.length === 0 ? (
          <p className="ev-empty">평가 지표별 점수가 없습니다.</p>
        ) : (
          <>
            {threshold !== null && (
              <p className="ev-sub">평가 기준선({scoreText(threshold)}점) 초과 시 폐기 위험도도 상승</p>
            )}
            <figure className="ev-chart" aria-label={`평가 지표별 점수: ${summary}`}>
              <div className="ev-legend">
                <span><i className="ev-swatch ev-swatch--base" />{threshold === null ? '점수' : `0–${scoreText(threshold)}점`}</span>
                {threshold !== null && <span><i className="ev-swatch ev-swatch--over" />{scoreText(threshold)}점 초과</span>}
              </div>
              <div className="ev-plot">
                <Suspense fallback={null}>
                  <EvidenceChart rows={rows} threshold={threshold} />
                </Suspense>
              </div>
            </figure>
            {rows.some((row) => row.weight !== null) && (
              <>
                <h3 className="ev-table-title">반영 비중 및 평가 근거</h3>
                <ul className="ev-table">
                  {rows.map((row) => (
                    <li key={row.type}>
                      <strong>{row.name}</strong>
                      <span>{row.weight === null ? '-' : `${weightText(row.weight)} 반영`}</span>
                      <span className="ev-basis">{basisText(row.basis)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </section>
    </>
  )
}
