import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { SessionProvider, usePreviewSession } from './SessionContext';
import { ToastProvider } from './ToastContext';
import { LandingPage } from '../pages/LandingPage';
import { ForgotPasswordPage } from '../pages/ForgotPasswordPage';
import { RegisterPage } from '../pages/RegisterPage';
import { LoginPage } from '../pages/LoginPage';
import { StudentDashboardPage } from '../pages/StudentDashboardPage';
import { DigitalTicketPage } from '../pages/DigitalTicketPage';
import { StudentProfilePage } from '../pages/StudentProfilePage';
import { VolunteerLoginPage } from '../pages/VolunteerLoginPage';
import { VolunteerForgotPasswordPage } from '../pages/VolunteerForgotPasswordPage';
import { VolunteerChangePasswordPage } from '../pages/VolunteerChangePasswordPage';
import { VolunteerScannerPage } from '../pages/VolunteerScannerPage';
import { VolunteerHistoryPage } from '../pages/VolunteerHistoryPage';
import { VolunteerGateInfoPage } from '../pages/VolunteerGateInfoPage';
import { AdminLoginPage } from '../pages/AdminLoginPage';
import { AdminDashboardPage } from '../pages/AdminDashboardPage';
import { AdminRegistrationsPage } from '../pages/AdminRegistrationsPage';
import { AdminAttendancePage } from '../pages/AdminAttendancePage';
import { AdminVolunteersPage } from '../pages/AdminVolunteersPage';
import { AdminGatesPage } from '../pages/AdminGatesPage';
import { AdminReportsPage } from '../pages/AdminReportsPage';
import { AdminSettingsPage } from '../pages/AdminSettingsPage';

function RequireRole({ allowedRoles, loginPath, skipFirstLoginCheck = false, children }) {
  const { user, role, booting } = usePreviewSession();

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#101114] text-sm font-semibold text-[#A7A9AE]">
        Verifying session...
      </div>
    );
  }

  if (!role || !allowedRoles.includes(role)) {
    return <Navigate to={loginPath} replace />;
  }

  if (!skipFirstLoginCheck && role === 'volunteer' && user?.mustChangePassword) {
    return <Navigate to="/volunteer/change-password" replace />;
  }

  return children;
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <ToastProvider>
          <SessionProvider>
            <Routes>
              <Route path="/" element={<LandingPage />} />

              {/* Attendee / Student Interface */}
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/register/:eventIdOrSlug" element={<RegisterPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route
                path="/student"
                element={
                  <RequireRole allowedRoles={['student']} loginPath="/login">
                    <StudentDashboardPage />
                  </RequireRole>
                }
              />
              <Route
                path="/student/profile"
                element={
                  <RequireRole allowedRoles={['student']} loginPath="/login">
                    <StudentProfilePage />
                  </RequireRole>
                }
              />
              <Route
                path="/ticket"
                element={
                  <RequireRole allowedRoles={['student']} loginPath="/login">
                    <DigitalTicketPage />
                  </RequireRole>
                }
              />

              {/* Volunteer Interface */}
              <Route path="/volunteer/login" element={<VolunteerLoginPage />} />
              <Route path="/volunteer/forgot-password" element={<VolunteerForgotPasswordPage />} />
              <Route
                path="/volunteer/change-password"
                element={
                  <RequireRole
                    allowedRoles={['volunteer']}
                    loginPath="/volunteer/login"
                    skipFirstLoginCheck={true}
                  >
                    <VolunteerChangePasswordPage />
                  </RequireRole>
                }
              />
              <Route
                path="/volunteer/scanner"
                element={
                  <RequireRole allowedRoles={['volunteer', 'admin']} loginPath="/volunteer/login">
                    <VolunteerScannerPage />
                  </RequireRole>
                }
              />
              <Route
                path="/volunteer/history"
                element={
                  <RequireRole allowedRoles={['volunteer', 'admin']} loginPath="/volunteer/login">
                    <VolunteerHistoryPage />
                  </RequireRole>
                }
              />
              <Route
                path="/volunteer/gate"
                element={
                  <RequireRole allowedRoles={['volunteer', 'admin']} loginPath="/volunteer/login">
                    <VolunteerGateInfoPage />
                  </RequireRole>
                }
              />

              {/* Organizer / Admin Interface */}
              <Route path="/admin/login" element={<AdminLoginPage />} />
              <Route
                path="/admin"
                element={
                  <RequireRole allowedRoles={['admin']} loginPath="/admin/login">
                    <AdminDashboardPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/registrations"
                element={
                  <RequireRole allowedRoles={['admin']} loginPath="/admin/login">
                    <AdminRegistrationsPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/attendance"
                element={
                  <RequireRole allowedRoles={['admin']} loginPath="/admin/login">
                    <AdminAttendancePage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/volunteers"
                element={
                  <RequireRole allowedRoles={['admin']} loginPath="/admin/login">
                    <AdminVolunteersPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/gates"
                element={
                  <RequireRole allowedRoles={['admin']} loginPath="/admin/login">
                    <AdminGatesPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/reports"
                element={
                  <RequireRole allowedRoles={['admin']} loginPath="/admin/login">
                    <AdminReportsPage />
                  </RequireRole>
                }
              />
              <Route
                path="/admin/settings"
                element={
                  <RequireRole allowedRoles={['admin']} loginPath="/admin/login">
                    <AdminSettingsPage />
                  </RequireRole>
                }
              />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </SessionProvider>
        </ToastProvider>
      </BrowserRouter>
    </MotionConfig>
  );
}
