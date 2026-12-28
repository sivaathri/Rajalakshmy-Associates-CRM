import React, { useState, Suspense, lazy } from 'react';
import { HashRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CRMProvider, useCRM } from './context/CRMContext';
import { Navbar } from './components/common/Navbar';
import { Sidebar } from './components/common/Sidebar';
import { FollowUpReminderModal } from './components/common/FollowUpReminderModal';
import { LogoutConfirmModal } from './components/common/LogoutConfirmModal';
import { ActiveCallModal } from './components/telecalling/ActiveCallModal';
import { Toast } from './components/common/Toast';
import { FadeArc } from './components/common/FadeArc';

// Pages (LoginPage eager for instant first paint; heavy routes code-split)
import { LoginPage } from './pages/LoginPage';
const lazyNamed = (loader, name) => lazy(() => loader().then(m => ({ default: m[name] })));
const DashboardPage = lazyNamed(() => import('./pages/DashboardPage'), 'DashboardPage');
const CustomerManagementPage = lazyNamed(() => import('./pages/CustomerManagementPage'), 'CustomerManagementPage');
const CustomerDatabasePage = lazyNamed(() => import('./pages/CustomerDatabasePage'), 'CustomerDatabasePage');
const TelecallingPage = lazyNamed(() => import('./pages/TelecallingPage'), 'TelecallingPage');
const OkFieldVisitsPage = lazyNamed(() => import('./pages/OkFieldVisitsPage'), 'OkFieldVisitsPage');
const DailyActivitiesPage = lazyNamed(() => import('./pages/DailyActivitiesPage'), 'DailyActivitiesPage');
const ResignationPage = lazyNamed(() => import('./pages/ResignationPage'), 'ResignationPage');
const AdvanceAmountPage = lazyNamed(() => import('./pages/AdvanceAmountPage'), 'AdvanceAmountPage');
const AttendancePage = lazyNamed(() => import('./pages/AttendancePage'), 'AttendancePage');
const BankLoginPage = lazyNamed(() => import('./pages/BankLoginPage'), 'BankLoginPage');
const AssignLeadsPage = lazyNamed(() => import('./pages/AssignLeadsPage'), 'AssignLeadsPage');
const StatementPage = lazyNamed(() => import('./pages/StatementPage'), 'StatementPage');
const UserManagementPage = lazyNamed(() => import('./pages/UserManagementPage'), 'UserManagementPage');
const SettingsPage = lazyNamed(() => import('./pages/SettingsPage'), 'SettingsPage');
const NotificationsPage = lazyNamed(() => import('./pages/NotificationsPage'), 'NotificationsPage');

const PageLoader = () => (
  <div className="min-h-[60vh] flex items-center justify-center">
    <FadeArc className="w-8 h-8 text-burgundy-900" />
  </div>
);

// Protected Route Guard with Role Verification
const ProtectedLayout = ({ children, requiredRoute }) => {
  const { currentUser, canAccessRoute, showToast } = useAuth();
  const { refreshData } = useCRM() || {};
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const location = useLocation();

  // Hit selected sidebar menu API on route change/refresh or account switch to display most recent MySQL data
  React.useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (currentUser && typeof refreshData === 'function') {
      refreshData(location.pathname);
    }
  }, [location.pathname, currentUser?.id]);

  const isUnauthorized = Boolean(currentUser && requiredRoute && !canAccessRoute(requiredRoute));

  React.useEffect(() => {
    if (isUnauthorized) {
      showToast(`Access Restricted: "${requiredRoute}" is not available for role ${currentUser.role}`, 'error');
    }
  }, [isUnauthorized, requiredRoute, currentUser?.role, showToast]);

  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  if (isUnauthorized) {
    return <Navigate to="/dashboard" replace />;
  }

  // Derive dynamic page title based on pathname
  const getPageTitle = (path) => {
    if (path.startsWith('/dashboard')) return 'Dashboard';
    if (path.startsWith('/notifications')) return 'Notification ';
    if (path.startsWith('/telecalling')) return 'Telecalling';
    if (path.startsWith('/ok-field-visits')) return 'OK & Field Visit Contacts';
    if (path.startsWith('/assigned-leads')) return 'Assign Lead • Tasks & Case Transfers';
    if (path.startsWith('/statement')) return 'Customer Bank Statement Analyzer';
    if (path === '/customers') return 'Customer Management Directory';
    if (path === '/database') return 'Master Database Export & Intelligence';
    if (path.startsWith('/customers/old/known') || path.startsWith('/database/old/known')) return 'Database • Old Known Numbers';
    if (path.startsWith('/customers/old/unknown') || path.startsWith('/database/old/unknown')) return 'Database • Old Unknown Numbers';
    if (path.startsWith('/customers/new/known') || path.startsWith('/database/new/known')) return 'Database • New Known Numbers';
    if (path.startsWith('/customers/new/unknown') || path.startsWith('/database/new/unknown')) return 'Database • New Unknown Numbers';
    if (path.startsWith('/bank-logins') || path.startsWith('/logins')) return 'Bank File Login & 2-Day Routine Console';
    if (path.startsWith('/daily-activities')) return 'Daily Activities';
    if (path.startsWith('/attendance')) return 'Daily Attendance & In-Punch';
    if (path.startsWith('/resignation')) return 'Resignation Management';
    if (path.startsWith('/advance-requests')) return 'Employee Advance Amount Requests & Approvals';
    if (path.startsWith('/advance')) return 'Employee Advance Amount';
    if (path.startsWith('/approve-leaves')) return 'Employee Leave Approvals & Requisitions';
    if (path.startsWith('/users') || path.startsWith('/user-management')) return 'User Management & Personnel Directory';
    if (path.startsWith('/settings')) return 'Settings';
    return 'Rajalakshmy Associates CRM';
  };

  return (
    <div className="min-h-screen bg-[#FAF6EF] flex">
      {/* Collapsible Sidebar */}
      <Sidebar isOpen={sidebarOpen} setIsOpen={setSidebarOpen} />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-x-hidden">
        <Navbar
          pageTitle={getPageTitle(location.pathname)}
          isSidebarOpen={sidebarOpen}
          toggleSidebar={() => setSidebarOpen(!sidebarOpen)}
        />

        <main className="flex-1 p-3 sm:p-4 md:p-6 w-full min-w-0">
          <div key={location.pathname} className="animate-page-enter">
            {children}
          </div>
        </main>
      </div>

      {/* Global Modals & Notifications */}
      <FollowUpReminderModal />
      <LogoutConfirmModal />
      <ActiveCallModal />
      <Toast />
    </div>
  );
};

export function App() {
  return (
    <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AuthProvider>
        <CRMProvider>
          <Suspense fallback={<PageLoader />}>
            <Routes>
            <Route path="/login" element={<LoginPage />} />

            <Route
              path="/dashboard"
              element={
                <ProtectedLayout requiredRoute="dashboard">
                  <DashboardPage />
                </ProtectedLayout>
              }
            />

            <Route
              path="/notifications"
              element={
                <ProtectedLayout requiredRoute="notifications">
                  <NotificationsPage />
                </ProtectedLayout>
              }
            />

            <Route
              path="/telecalling"
              element={
                <ProtectedLayout requiredRoute="telecalling">
                  <TelecallingPage />
                </ProtectedLayout>
              }
            />

            <Route
              path="/ok-field-visits"
              element={
                <ProtectedLayout requiredRoute="ok-field-visits">
                  <OkFieldVisitsPage />
                </ProtectedLayout>
              }
            />

            <Route
              path="/assigned-leads"
              element={
                <ProtectedLayout requiredRoute="assigned-leads">
                  <AssignLeadsPage />
                </ProtectedLayout>
              }
            />

            <Route
              path="/statement"
              element={
                <ProtectedLayout requiredRoute="statement">
                  <StatementPage />
                </ProtectedLayout>
              }
            />

            <Route
              path="/customers"
              element={
                <ProtectedLayout requiredRoute="customers">
                  <CustomerManagementPage />
                </ProtectedLayout>
              }
            />

            <Route
              path="/database"
              element={
                <ProtectedLayout requiredRoute="database">
                  <CustomerDatabasePage />
                </ProtectedLayout>
              }
            />

            <Route
              path="/customers/:dbType/:custType"
              element={
                <ProtectedLayout requiredRoute="database">
                  <CustomerDatabasePage />
                </ProtectedLayout>
              }
            />

            <Route
              path="/database/:dbType/:custType"
              element={
                <ProtectedLayout requiredRoute="database">
                  <CustomerDatabasePage />
                </ProtectedLayout>
              }
            />

            {/* Bank Loan File Login Console (Req 2, 4, 5, 6) */}
            <Route
              path="/bank-logins"
              element={
                <ProtectedLayout requiredRoute="bank-logins">
                  <BankLoginPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/logins"
              element={
                <ProtectedLayout requiredRoute="logins">
                  <BankLoginPage />
                </ProtectedLayout>
              }
            />

            {/* Legacy enquiry redirects */}
            <Route path="/enquiry" element={<Navigate to="/dashboard" replace />} />
            <Route path="/enquiries" element={<Navigate to="/dashboard" replace />} />

            <Route
              path="/daily-activities"
              element={
                <ProtectedLayout requiredRoute="daily-activities">
                  <DailyActivitiesPage />
                </ProtectedLayout>
              }
            />

            <Route
              path="/attendance"
              element={
                <ProtectedLayout requiredRoute="attendance">
                  <AttendancePage />
                </ProtectedLayout>
              }
            />

            <Route
              path="/resignation"
              element={
                <ProtectedLayout requiredRoute="resignation">
                  <ResignationPage />
                </ProtectedLayout>
              }
            />

            <Route
              path="/advance-requests"
              element={
                <ProtectedLayout requiredRoute="advance-requests">
                  <AdvanceAmountPage />
                </ProtectedLayout>
              }
            />

            <Route
              path="/approve-leaves"
              element={
                <ProtectedLayout requiredRoute="approve-leaves">
                  <AttendancePage initialTab="leaves" />
                </ProtectedLayout>
              }
            />

            <Route
              path="/advance"
              element={
                <ProtectedLayout requiredRoute="advance">
                  <AdvanceAmountPage />
                </ProtectedLayout>
              }
            />

            <Route
              path="/users"
              element={
                <ProtectedLayout requiredRoute="users">
                  <UserManagementPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/user-management"
              element={<Navigate to="/users" replace />}
            />

            <Route
              path="/settings"
              element={
                <ProtectedLayout requiredRoute="settings">
                  <SettingsPage />
                </ProtectedLayout>
              }
            />

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </Suspense>
        </CRMProvider>
      </AuthProvider>
    </Router>
  );
}

export default App;
