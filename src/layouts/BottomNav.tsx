import { motion } from 'motion/react'
import { LayoutDashboard, ScanText, PanelsTopLeft, LibraryBig, type LucideIcon } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { NAV_ITEMS, getActiveNavKey, type NavKey } from './navigation'

const icons: Record<NavKey, LucideIcon> = {
  home: LayoutDashboard,
  scan: ScanText,
  shelf: PanelsTopLeft,
  books: LibraryBig,
}

export default function BottomNav() {
  const { pathname } = useLocation()
  const active = getActiveNavKey(pathname)

  return (
    <nav className="app-nav" aria-label="주 메뉴">
      {NAV_ITEMS.map((item) => {
        const Icon = icons[item.key]
        const content = (
          <span className="app-tab-in">
            <Icon size={22} aria-hidden />
            <span className="app-tab-label">{item.label}</span>
          </span>
        )
        if (item.to === undefined) {
          return (
            <button key={item.key} type="button" className="app-tab" disabled aria-label={`${item.label} (준비 중)`}>
              {content}
            </button>
          )
        }
        const isActive = active === item.key
        return (
          <Link
            key={item.key}
            to={item.to}
            className={isActive ? 'app-tab app-tab--on' : 'app-tab'}
            aria-current={isActive ? 'page' : undefined}
          >
            {content}
            {isActive && <motion.span className="nav-mark" layoutId="nav-mark" aria-hidden />}
          </Link>
        )
      })}
    </nav>
  )
}
