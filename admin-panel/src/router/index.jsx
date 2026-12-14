import React, { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useSelector } from 'react-redux';

import LoginPage from '../pages/Login/LoginPage';
import AdminLayout from '../components/layout/AdminLayout';

const DashboardPage = lazy(() => import('../pages/Dashboard/DashboardPage'));
const UsersPage = lazy(() => import('../pages/Users/UsersPage'));
const GroupsPage = lazy(() => import('../pages/Groups/GroupsPage'));
const BranchesPage = lazy(() => import('../pages/Branches/BranchesPage'));
const InventoryPage = lazy(() => import('../pages/Inventory/InventoryPage'));
const FinancePage = lazy(() => import('../pages/Finance/FinancePage'));
const TrainingPage = lazy(() => import('../pages/Training/TrainingPage'));
const CoursesPage = lazy(() => import('../pages/Courses/CoursesPage'));
const PaymentsPage = lazy(() => import('../pages/Payments/PaymentsPage'));
const SalaryPage = lazy(() => import('../pages/Salary/SalaryPage'));
const ChatsPage = lazy(() => import('../pages/Chats/ChatsPage'));
const SettingsPage = lazy(() => import('../pages/Settings/SettingsPage'));
const ConsentsPage = lazy(() => import('../pages/Consents/ConsentsPage'));
const AuditLogsPage = lazy(() => import('../pages/Audit/AuditLogsPage'));

const PageLoader = () => (
  <div style={{ padding: 20, textAlign: 'center', color: '#64748b' }}>
    Загрузка...
  </div>
);

const PrivateRoute = ({ children }) => {
  const { isAuthenticated, loading, initialized } = useSelector(
    (state) => state.auth
  );

  if (!initialized || loading) {
    return (
      <div style={{ padding: '20px', textAlign: 'center' }}>Загрузка...</div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return children;
};

const AppRouter = () => {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />

      <Route
        path="/"
        element={
          <PrivateRoute>
            <AdminLayout>
              <DashboardPage />
            </AdminLayout>
          </PrivateRoute>
        }
      />

      <Route
        path="/users"
        element={
          <PrivateRoute>
            <AdminLayout>
              <UsersPage />
            </AdminLayout>
          </PrivateRoute>
        }
      />

      <Route
        path="/finance"
        element={
          <PrivateRoute>
            <AdminLayout>
              <FinancePage />
            </AdminLayout>
          </PrivateRoute>
        }
      />

      <Route
        path="/inventory"
        element={
          <PrivateRoute>
            <AdminLayout>
              <InventoryPage />
            </AdminLayout>
          </PrivateRoute>
        }
      />

      <Route
        path="/branches"
        element={
          <PrivateRoute>
            <AdminLayout>
              <BranchesPage />
            </AdminLayout>
          </PrivateRoute>
        }
      />

      <Route
        path="/groups"
        element={
          <PrivateRoute>
            <AdminLayout>
              <GroupsPage />
            </AdminLayout>
          </PrivateRoute>
        }
      />

      <Route
        path="/courses"
        element={
          <PrivateRoute>
            <AdminLayout>
              <CoursesPage />
            </AdminLayout>
          </PrivateRoute>
        }
      />

      <Route
        path="/payments"
        element={
          <PrivateRoute>
            <AdminLayout>
              <PaymentsPage />
            </AdminLayout>
          </PrivateRoute>
        }
      />

      <Route
        path="/salary"
        element={
          <PrivateRoute>
            <AdminLayout>
              <SalaryPage />
            </AdminLayout>
          </PrivateRoute>
        }
      />

      <Route
        path="/chats"
        element={
          <PrivateRoute>
            <AdminLayout>
              <ChatsPage />
            </AdminLayout>
          </PrivateRoute>
        }
      />

      <Route
        path="/chats/:chatId"
        element={
          <PrivateRoute>
            <AdminLayout>
              <ChatsPage />
            </AdminLayout>
          </PrivateRoute>
        }
      />

      <Route
        path="/settings"
        element={
          <PrivateRoute>
            <AdminLayout>
              <SettingsPage />
            </AdminLayout>
          </PrivateRoute>
        }
      />

      <Route
        path="/consents"
        element={
          <PrivateRoute>
            <AdminLayout>
              <ConsentsPage />
            </AdminLayout>
          </PrivateRoute>
        }
      />

      <Route
        path="/audit-logs"
        element={
          <PrivateRoute>
            <AdminLayout>
              <AuditLogsPage />
            </AdminLayout>
          </PrivateRoute>
        }
      />

      <Route
        path="/training"
        element={
          <PrivateRoute>
            <AdminLayout>
              <TrainingPage />
            </AdminLayout>
          </PrivateRoute>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
};

export default AppRouter;