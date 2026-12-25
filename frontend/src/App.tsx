import { Component, type ErrorInfo, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import { ProtectedRoute } from './auth/ProtectedRoute';
import { WsProvider } from './ws/WsProvider';
import { ToastProvider } from './components';
import { PublicLayout } from './layouts/PublicLayout';
import { ContactBookLayout } from './layouts/ContactBookLayout';
import { AdminLayout } from './layouts/AdminLayout';

import { HomePage } from './pages/public/HomePage';
import { PhilosophyPage } from './pages/public/PhilosophyPage';
import { TeachersPage } from './pages/public/TeachersPage';
import { FacilitiesPage } from './pages/public/FacilitiesPage';
import { AnnouncementsPage } from './pages/public/AnnouncementsPage';
import { CalendarPage } from './pages/public/CalendarPage';
import { TourBookingPage } from './pages/public/TourBookingPage';

import { LoginPage } from './pages/auth/LoginPage';
import { ActivatePage } from './pages/auth/ActivatePage';

import { ContactBookLanding } from './pages/contact-book/ContactBookLanding';
import { ParentContactBookPage } from './pages/contact-book/ParentContactBookPage';
import { TeacherContactBookPage } from './pages/contact-book/TeacherContactBookPage';
import { AdminAuditContactPage } from './pages/contact-book/AdminAuditContactPage';

import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminContentPage } from './pages/admin/AdminContentPage';
import { AdminAnnouncementsCalendarPage } from './pages/admin/AdminAnnouncementsCalendarPage';
import { AdminToursPage } from './pages/admin/AdminToursPage';
import { AdminAccountsClassesPage } from './pages/admin/AdminAccountsClassesPage';

class RootErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; message: string }> {
  state = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    void error;
    void info;
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="container section">
          <div className="state-card state-card--error" role="alert">
            <h1 className="state-card__title">頁面發生非預期錯誤</h1>
            <p className="state-card__desc">{this.state.message || '請重新整理頁面後再試一次。'}</p>
            <button type="button" className="btn btn--primary" onClick={() => window.location.reload()}>
              重新整理
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  return (
    <RootErrorBoundary>
      <BrowserRouter>
        <ToastProvider>
          <AuthProvider>
            <WsProvider>
              <Routes>
                {/* Public Website */}
                <Route element={<PublicLayout />}>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/philosophy" element={<PhilosophyPage />} />
                  <Route path="/teachers" element={<TeachersPage />} />
                  <Route path="/facilities" element={<FacilitiesPage />} />
                  <Route path="/announcements" element={<AnnouncementsPage />} />
                  <Route path="/announcements/:id" element={<AnnouncementsPage />} />
                  <Route path="/calendar" element={<CalendarPage />} />
                  <Route path="/tour-booking" element={<TourBookingPage />} />
                </Route>

                {/* Auth */}
                <Route path="/login" element={<LoginPage />} />
                <Route path="/activate" element={<ActivatePage />} />

                {/* Contact Book System (Pure Web RWD) */}
                <Route path="/contact-book" element={<ContactBookLanding />} />
                <Route element={<ContactBookLayout />}>
                  <Route
                    path="/contact-book/parent"
                    element={
                      <ProtectedRoute allowedRoles={['parent']}>
                        <ParentContactBookPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/contact-book/teacher"
                    element={
                      <ProtectedRoute allowedRoles={['teacher']}>
                        <TeacherContactBookPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/contact-book/audit"
                    element={
                      <ProtectedRoute allowedRoles={['admin']}>
                        <AdminAuditContactPage />
                      </ProtectedRoute>
                    }
                  />
                </Route>

                {/* Route aliases aligned with sitemap SVG */}
                <Route path="/contact/parent" element={<Navigate to="/contact-book/parent" replace />} />
                <Route path="/contact/teacher" element={<Navigate to="/contact-book/teacher" replace />} />

                {/* Admin Management System */}
                <Route
                  path="/admin"
                  element={
                    <ProtectedRoute allowedRoles={['admin']}>
                      <AdminLayout />
                    </ProtectedRoute>
                  }
                >
                  <Route index element={<AdminDashboardPage />} />
                  <Route path="content" element={<AdminContentPage />} />
                  <Route path="announcements-calendar" element={<AdminAnnouncementsCalendarPage />} />
                  <Route path="tours" element={<AdminToursPage />} />
                  <Route path="accounts-classes" element={<AdminAccountsClassesPage />} />
                  {/* Clean aliases matching sitemap SVG */}
                  <Route path="announcements" element={<Navigate to="/admin/announcements-calendar" replace />} />
                  <Route path="calendar" element={<Navigate to="/admin/announcements-calendar" replace />} />
                  <Route path="accounts" element={<Navigate to="/admin/accounts-classes" replace />} />
                  <Route path="audit" element={<Navigate to="/admin/accounts-classes?tab=audit" replace />} />
                </Route>

                {/* Fallback */}
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </WsProvider>
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
    </RootErrorBoundary>
  );
}

export default App;
