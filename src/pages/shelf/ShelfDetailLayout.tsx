import type { ReactNode } from 'react'
import Page from '@/components/common/Page'
import { UserIcon } from '@/components/common/icons'
import '@/pages/scan/scanDetail.css'
import './shelfMap.css'

/** 서가 상세 두 화면의 공통 틀 */
export default function ShelfDetailLayout({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  return (
    <Page
      title="서가 상세"
      onBack={onBack}
      right={
        <button type="button" className="pg-action" disabled aria-label="내 정보 (준비 중)">
          <UserIcon size={18} />
        </button>
      }
    >
      {children}
    </Page>
  )
}
