import { createBrowserRouter, redirect } from 'react-router-dom'
import MainLayout from '@/layouts/MainLayout'
import HomePage from '@/pages/home/HomePage'
import DisposedBooksPage from '@/pages/home/DisposedBooksPage'
import NotFoundPage from '@/pages/NotFoundPage'
import ScanCreatePage from '@/pages/scan/ScanCreatePage'
import ScanDetailPage from '@/pages/scan/ScanDetailPage'
import ScanListPage from '@/pages/scan/ScanListPage'
import SettingsPage from '@/pages/settings/SettingsPage'
import CatalogPage from '@/pages/books/CatalogPage'
import BooksDashboard from '@/pages/books/BooksDashboard'
import MyPage from '@/pages/me/MyPage'
import LibrarianRequestsPage from '@/pages/me/LibrarianRequestsPage'
import SessionShelfDetailPage from '@/pages/shelf/SessionShelfDetailPage'
import SessionShelfMapPage from '@/pages/shelf/SessionShelfMapPage'
import BookDetailPage from '@/pages/shelf/BookDetailPage'
import ShelfDetailPage from '@/pages/shelf/ShelfDetailPage'
import DisposalEvidencePage from '@/pages/shelf/evidence/DisposalEvidencePage'
import ShelfLayoutPage from '@/pages/shelf/ShelfLayoutPage'
import ShelfMapPage from '@/pages/shelf/ShelfMapPage'
import SplashPage from '@/pages/onboarding/SplashPage'
import OnboardingPage from '@/pages/onboarding/OnboardingPage'
import LoginPage from '@/pages/auth/LoginPage'
import SignupPage from '@/pages/auth/SignupPage'
import SignupCompletePage from '@/pages/auth/SignupCompletePage'
import { mainEntryRedirect } from '@/auth/guard'

export const router = createBrowserRouter([
  { path: '/splash', element: <SplashPage /> },
  { path: '/onboarding', element: <OnboardingPage /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/signup', element: <SignupPage /> },
  { path: '/signup/complete', element: <SignupCompletePage /> },
  {
    path: '/',
    element: <MainLayout />,
    loader: () => {
      const to = mainEntryRedirect()
      return to ? redirect(to) : null
    },
    children: [
      { index: true, element: <HomePage /> },
      { path: 'disposed', element: <DisposedBooksPage /> },
      { path: 'scan', element: <ScanListPage /> },
      { path: 'scan/new', element: <ScanCreatePage /> },
      { path: 'scan/:sessionId', element: <ScanDetailPage /> },
      { path: 'scan/:sessionId/shelf-map', element: <SessionShelfMapPage /> },
      { path: 'scan/:sessionId/shelf-map/:shelfId', element: <SessionShelfDetailPage /> },
      { path: 'shelf', element: <ShelfMapPage /> },
      { path: 'shelf/layout', element: <ShelfLayoutPage /> },
      { path: 'shelf/books/:bookId', element: <BookDetailPage /> },
      { path: 'shelf/evidence/:sessionId/:bookId', element: <DisposalEvidencePage /> },
      { path: 'shelf/:shelfId', element: <ShelfDetailPage /> },
      { path: 'books', element: <BooksDashboard /> },
      { path: 'books/list', element: <CatalogPage /> },
      { path: 'books/settings', element: <SettingsPage /> },
      { path: 'books/:bookId', element: <BookDetailPage catalog /> },
      { path: 'books/:bookId/evaluation/:sessionId', element: <DisposalEvidencePage catalog /> },
      { path: 'settings', loader: () => redirect('/books/settings') },
      { path: 'me', element: <MyPage /> },
      { path: 'me/librarian-requests', element: <LibrarianRequestsPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
