import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { ConfirmProvider } from './components/ui/confirm'
import { AppShell } from './components/AppShell'
import { JoinPage } from './pages/JoinPage'
import { LoginPage } from './pages/LoginPage'
import { NotFoundPage } from './pages/NotFoundPage'
import {
  BoardPage,
  PageFilePreloader,
  SchedulePage,
  TripSettingsPage,
} from './pages/page-files'
import { TripLayout } from './pages/TripLayout'
import { TripsPage } from './pages/TripsPage'
import { DevLoginProvider } from './dev-login'
import { RequireAuth } from './RequireAuth'
import { ListFollowsMapProvider } from './list-follows-map'
import { SessionProvider } from './session'
import { ThemeProvider } from './theme'

// Admins only, so not part of everyone's first load (C-OPS-17).
const ActivityPage = lazy(() =>
  import('./admin/ActivityPage').then((m) => ({ default: m.ActivityPage })),
)
const AdminGate = lazy(() =>
  import('./admin/AdminLayout').then((m) => ({ default: m.AdminGate })),
)
const AuditPage = lazy(() =>
  import('./admin/AuditPage').then((m) => ({ default: m.AuditPage })),
)
const DashboardPage = lazy(() =>
  import('./admin/DashboardPage').then((m) => ({ default: m.DashboardPage })),
)
const RequestsPage = lazy(() =>
  import('./admin/RequestsPage').then((m) => ({ default: m.RequestsPage })),
)
const SettingsPage = lazy(() =>
  import('./admin/SettingsPage').then((m) => ({ default: m.SettingsPage })),
)
const StoragePage = lazy(() =>
  import('./admin/StoragePage').then((m) => ({ default: m.StoragePage })),
)
const TripPage = lazy(() =>
  import('./admin/TripPage').then((m) => ({ default: m.TripPage })),
)
const AdminTripsPage = lazy(() =>
  import('./admin/TripsPage').then((m) => ({ default: m.TripsPage })),
)
const UserPage = lazy(() =>
  import('./admin/UserPage').then((m) => ({ default: m.UserPage })),
)
const UsersPage = lazy(() =>
  import('./admin/UsersPage').then((m) => ({ default: m.UsersPage })),
)
// Pages of their own that most visits never open.
const PhotobookPage = lazy(() =>
  import('./pages/PhotobookPage').then((m) => ({ default: m.PhotobookPage })),
)
const AccountPage = lazy(() =>
  import('./pages/AccountPage').then((m) => ({ default: m.AccountPage })),
)
const SharePage = lazy(() =>
  import('./share/SharePage').then((m) => ({ default: m.SharePage })),
)
const SharedPlanPage = lazy(() =>
  import('./pages/SharedPlanPage').then((m) => ({ default: m.SharedPlanPage })),
)

/**
 * R-85-05: the shared plan is a page of its own, outside the session and the
 * app shell, so it makes no call that needs a login. Nothing in the app
 * navigates to it; the link always loads the page.
 */
export function App() {
  const shared = /^\/shared\/([^/]+)\/?$/.exec(window.location.pathname)
  if (!shared?.[1]) return <BoardApp />
  return (
    <ThemeProvider>
      <Suspense fallback={null}>
        <SharedPlanPage token={shared[1]} />
      </Suspense>
    </ThemeProvider>
  )
}

function BoardApp() {
  return (
    <ThemeProvider>
      <ListFollowsMapProvider>
        <BrowserRouter>
          <SessionProvider>
            <PageFilePreloader />
            <DevLoginProvider>
              <ConfirmProvider>
                <Routes>
                  <Route element={<AppShell />}>
                    <Route
                      path="/"
                      element={<Navigate to="/trips" replace />}
                    />
                    <Route path="/login" element={<LoginPage />} />
                    <Route path="/join/:code" element={<JoinPage />} />
                    <Route
                      path="/trips"
                      element={
                        <RequireAuth>
                          <TripsPage />
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="/trips/:id"
                      element={
                        <RequireAuth>
                          <TripLayout />
                        </RequireAuth>
                      }
                    >
                      <Route index element={<BoardPage />} />
                      <Route path="schedule" element={<SchedulePage />} />
                      <Route
                        path="photos"
                        element={
                          <Suspense fallback={null}>
                            <PhotobookPage />
                          </Suspense>
                        }
                      />
                      <Route path="settings" element={<TripSettingsPage />} />
                    </Route>
                    <Route
                      path="/share"
                      element={
                        <RequireAuth>
                          <Suspense fallback={null}>
                            <SharePage />
                          </Suspense>
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="/account"
                      element={
                        <RequireAuth>
                          <Suspense fallback={null}>
                            <AccountPage />
                          </Suspense>
                        </RequireAuth>
                      }
                    />
                    <Route path="*" element={<NotFoundPage />} />
                  </Route>
                  <Route
                    path="/admin"
                    element={
                      <RequireAuth>
                        <Suspense fallback={null}>
                          <AdminGate />
                        </Suspense>
                      </RequireAuth>
                    }
                  >
                    <Route index element={<DashboardPage />} />
                    <Route path="users" element={<UsersPage />} />
                    <Route path="users/:id" element={<UserPage />} />
                    <Route path="trips" element={<AdminTripsPage />} />
                    <Route path="trips/:id" element={<TripPage />} />
                    <Route path="activity" element={<ActivityPage />} />
                    <Route path="storage" element={<StoragePage />} />
                    <Route path="requests" element={<RequestsPage />} />
                    <Route path="settings" element={<SettingsPage />} />
                    <Route path="audit" element={<AuditPage />} />
                  </Route>
                </Routes>
              </ConfirmProvider>
            </DevLoginProvider>
          </SessionProvider>
        </BrowserRouter>
      </ListFollowsMapProvider>
    </ThemeProvider>
  )
}
