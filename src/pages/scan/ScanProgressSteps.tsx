import { CheckCircleIcon, CheckIcon, ClockIcon } from '@/components/common/icons'
import type { ScanSessionResponse } from '@/types/scan/api'
import ScanAnalysisSection from './ScanAnalysisSection'
import ScanRoom from './ScanRoom'
import { showsAnalysis } from './scanAnalysisView'
import { getProgressView } from './scanDetailView'

/** 진행 단계와 서가별 알림, 회차 전체의 최초 분석 결과를 함께 보여 준다. */
export default function ScanProgressSteps({ session }: { session: ScanSessionResponse }) {
  const { status } = session
  const view = getProgressView(status)
  const notice = (
    <div className="scan-notice-card" role="status" aria-atomic="true">
      {status === 'IN_PROGRESS' && (
        <svg className="monitor-only scan-wait-icon" viewBox="0 0 164 100" fill="none" aria-hidden="true">
          <path
            d="M6 28V9h20m112 0h20v19m0 44v19h-20M26 91H6V72"
            stroke="currentColor"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <rect x="32" y="30" width="17" height="45" rx="3" fill="#6199e9" />
          <rect x="53" y="19" width="22" height="56" rx="3" fill="#204f9f" />
          <rect x="79" y="26" width="13" height="49" rx="3" fill="#83b7fa" />
          <rect x="96" y="29" width="18" height="49" rx="3" transform="rotate(-18 96 29)" fill="#e4ac51" />
          <path d="M37 39h7m15-9h10m-10 36h10m34-29 7-2" stroke="white" strokeWidth="3" strokeLinecap="round" />
          <path className="scan-beam" d="M15 50h134" stroke="#028ad8" strokeWidth="3" strokeLinecap="round" />
        </svg>
      )}
      <span className="scan-notice-card-icon">
        {view.notice.icon === 'clock' ? <ClockIcon size={22} /> : <CheckCircleIcon size={22} />}
      </span>
      <div key={status} className="scan-notice-content">
        <p className="scan-notice-card-title">{view.notice.title}</p>
        <p className="scan-notice-card-text">{view.notice.text}</p>
      </div>
    </div>
  )

  return (
    <section className="scan-progress" data-status={status}>
      <p className="scan-section-title">{view.sectionTitle}</p>
      <ol className="scan-step-list">
        {view.steps.map((step, index) => (
          <li key={step.title} className={`scan-step scan-step--${step.state}`}>
            <span className="scan-step-mark">{step.state === 'done' ? <CheckIcon size={16} /> : index + 1}</span>
            <div className="scan-step-body">
              <div className="scan-step-head">
                <span className="scan-step-title">{step.title}</span>
                {step.state === 'current' && <span className="scan-step-tag scan-step-tag--current">현재 단계</span>}
                {step.state === 'done' && <span className="scan-step-tag scan-step-tag--done">완료</span>}
              </div>
              <p className="scan-step-desc">{step.description}</p>
            </div>
          </li>
        ))}
      </ol>
      {session.zone ? (
        <ScanRoom session={session} zone={session.zone} statusTitle={view.notice.title} fallback={notice} />
      ) : (
        notice
      )}
      {showsAnalysis(status) && <ScanAnalysisSection sessionId={session.id} />}
    </section>
  )
}
