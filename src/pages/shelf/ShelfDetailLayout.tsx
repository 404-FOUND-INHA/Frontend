import type { ReactNode } from 'react'
import Page from '@/components/common/Page'
import ProfileButton from '@/pages/me/ProfileButton'
import '@/pages/scan/scanDetail.css'
import './shelfMap.css'

/** 서가 상세 두 화면의 공통 틀 */
export default function ShelfDetailLayout({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  return (
    <Page title="서가 상세" onBack={onBack} right={<ProfileButton />}>
      {children}
    </Page>
  )
}
