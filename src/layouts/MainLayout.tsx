import { MotionConfig } from 'motion/react'
import { Tooltip } from '@base-ui/react/tooltip'
import { useMonitor } from '@/monitor/useMonitor'
import { useShelfCapturePreloader } from '@/monitor/useShelfCapturePreload'
import { ViewTransition } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import logo from '@/assets/libsync-library-wordmark.svg'
import ProfileButton from '@/components/common/ProfileButton'
import BottomNav from './BottomNav'
import './mainLayout.css'

export default function MainLayout() {
  const monitor = useMonitor()
  const preloadCapture = useShelfCapturePreloader(monitor)
  const { pathname } = useLocation()
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.24, ease: [0.2, 0.7, 0.2, 1] }}>
      <Tooltip.Provider delay={400}>
        <div className="app">
          <div className="app-menu">
            <Link className="monitor-brand" to="/"><img src={logo} alt="LibSync" /></Link>
            <BottomNav />
            {monitor && <div className="monitor-user"><ProfileButton /></div>}
          </div>
          <main className="app-main">
            <ViewTransition key={pathname} enter="page-enter" exit="page-exit" update="none">
              <Outlet context={preloadCapture} />
            </ViewTransition>
          </main>
        </div>
      </Tooltip.Provider>
    </MotionConfig>
  )
}
