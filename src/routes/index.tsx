import type { ComponentType } from 'react'
import { createBrowserRouter, redirect } from 'react-router-dom'
import { mainEntryRedirect } from '@/auth/guard'
import { apiMode } from '@/config/env'
import { markOnboardingDone } from '@/utils/onboarding'

// React Router가 새 화면 모듈을 준비하는 동안 현재 화면과 탐색 메뉴를 유지한다.
function page(load: () => Promise<{ default: ComponentType }>) {
  return async () => ({ Component: (await load()).default })
}

const bookDetail = () => import('@/pages/shelf/BookDetailPage')
const evidence = () => import('@/pages/shelf/evidence/DisposalEvidencePage')

function catalogPage(load: () => Promise<{ default: ComponentType<{ catalog: boolean }> }>) {
  return async () => {
    const { default: Page } = await load()
    return { element: <Page catalog /> }
  }
}

export const router = createBrowserRouter([
  {
    hydrateFallbackElement: <div className="route-loading" role="status">불러오는 중…</div>,
    children: [
      { path: '/splash', lazy: page(() => import('@/pages/onboarding/SplashPage')) },
      { path: '/onboarding', lazy: page(() => import('@/pages/onboarding/OnboardingPage')) },
      { path: '/login', lazy: page(() => import('@/pages/auth/LoginPage')) },
      { path: '/signup', lazy: page(() => import('@/pages/auth/SignupPage')) },
      { path: '/signup/complete', lazy: page(() => import('@/pages/auth/SignupCompletePage')) },
      {
        path: '/',
        lazy: page(() => import('@/layouts/MainLayout')),
        loader: ({ request }) => {
          if (import.meta.env.DEV && apiMode() === 'mock' && new URL(request.url).searchParams.has('preview')) {
            markOnboardingDone()
          }
          const to = mainEntryRedirect()
          return to ? redirect(to) : null
        },
        children: [
          { index: true, lazy: page(() => import('@/pages/home/HomePage')) },
          { path: 'disposed', lazy: page(() => import('@/pages/home/DisposedBooksPage')) },
          { path: 'scan', lazy: page(() => import('@/pages/scan/ScanListPage')) },
          { path: 'scan/new', lazy: page(() => import('@/pages/scan/ScanCreatePage')) },
          { path: 'scan/:sessionId', lazy: page(() => import('@/pages/scan/ScanDetailPage')) },
          { path: 'scan/:sessionId/shelf-map', lazy: page(() => import('@/pages/shelf/SessionShelfMapPage')) },
          { path: 'scan/:sessionId/shelf-map/:shelfId', lazy: page(() => import('@/pages/shelf/SessionShelfDetailPage')) },
          { path: 'shelf', lazy: page(() => import('@/pages/shelf/ShelfMapPage')) },
          { path: 'shelf/layout', lazy: page(() => import('@/pages/shelf/ShelfLayoutPage')) },
          { path: 'shelf/books/:bookId', lazy: page(bookDetail) },
          { path: 'shelf/evidence/:sessionId/:bookId', lazy: page(evidence) },
          { path: 'shelf/:shelfId', lazy: page(() => import('@/pages/shelf/ShelfDetailPage')) },
          { path: 'books', lazy: page(() => import('@/pages/books/BooksDashboard')) },
          { path: 'books/list', lazy: page(() => import('@/pages/books/CatalogPage')) },
          { path: 'books/settings', lazy: page(() => import('@/pages/settings/SettingsPage')) },
          { path: 'books/:bookId', lazy: catalogPage(bookDetail) },
          { path: 'books/:bookId/evaluation/:sessionId', lazy: catalogPage(evidence) },
          { path: 'settings', loader: () => redirect('/books/settings'), element: null },
          { path: 'me', lazy: page(() => import('@/pages/me/MyPage')) },
          { path: 'me/librarian-requests', lazy: page(() => import('@/pages/me/LibrarianRequestsPage')) },
          { path: '*', lazy: page(() => import('@/pages/NotFoundPage')) },
        ],
      },
    ],
  },
])
