import React, { useEffect, useRef, lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';

import { loadUser } from './store/slices/authSlice';
import { initSocket, fetchDialogs } from './store/slices/chatSlice';
import { ensureSocketConnected } from './utils/socket';
import './utils/installPrompt';

import BottomNav from './components/navigation/BottomNav';
import Header from './components/navigation/Header';
import LoginPage from './pages/Auth/LoginPage';
import PrivacyPolicy from './pages/PrivacyPolicy/PrivacyPolicy';
import ConsentModal from './components/consent/ConsentModal';
import PrivateRoute from './components/common/PrivateRoute';

import './App.scss';

const HomePage = lazy(() => import('./pages/Home/HomePage'));
const CoursesPage = lazy(() => import('./pages/Courses/CoursesPage'));
const ChatsPage = lazy(() => import('./pages/Chats/ChatsPage'));
const SchedulePage = lazy(() => import('./pages/Schedule/SchedulePage'));
const ProfilePage = lazy(() => import('./pages/Profile/ProfilePage'));
const TeacherGroupsPage = lazy(() => import('./pages/Teacher/TeacherGroupsPage'));
const InventoryPage = lazy(() => import('./pages/Inventory/InventoryPage'));
const PlatformPage = lazy(() => import('./pages/Platform/PlatformPage'));
const PlatformAuditLogPage = lazy(() => import('./pages/Platform/AuditLogPage'));

const PageLoader = () => (
  <div
    style={{
      display: 'flex',
      minHeight: '40vh',
      alignItems: 'center',
      justifyContent: 'center',
      color: '#64748b',
      fontSize: 15,
    }}
  >
    Загрузка...
  </div>
);

// Публичные страницы: вход и политика конфиденциальности.
const PUBLIC_PATHS = ['/login', '/privacy-policy'];

function App() {
  const dispatch = useDispatch();
  const location = useLocation();
  // ИСПРАВЛЕНО: Добавлен loading в useSelector
  const { user, impersonation, isAuthenticated, loading } = useSelector((s) => s.auth);

  const isPublic = PUBLIC_PATHS.includes(location.pathname);
  const authRefreshed = useRef(false);

  // Профиль обновляем один раз в фоне. Если пользователь уже есть в кэше,
  // интерфейс показывается сразу, а /me уточняет данные.
  useEffect(() => {
    if (isPublic || authRefreshed.current) return;
    authRefreshed.current = true;
    dispatch(loadUser());
  }, [dispatch, isPublic]);

  useEffect(() => {
    if (user?.id && user?.role !== 'platform_admin') {
      dispatch(initSocket());
      dispatch(fetchDialogs());
    }
  }, [dispatch, user?.id, user?.role]);

  // iPhone/Android: после выхода из фона сокет мог отвалиться.
  // Переподключаем его со свежим токеном и обновляем список диалогов.
  useEffect(() => {
    if (!user?.id || user?.role === 'platform_admin') return undefined;

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        ensureSocketConnected();
        dispatch(fetchDialogs());
      }
    };

    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleResume);
    window.addEventListener('online', handleResume);

    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleResume);
      window.removeEventListener('online', handleResume);
    };
  }, [dispatch, user?.id, user?.role]);

  // ИСПРАВЛЕНО: Глобальный экран загрузки, чтобы избежать мигания страницы логина
  if (loading && !isPublic) {
    return (
      <div style={{ display: 'flex', height: '100vh', justifyContent: 'center', alignItems: 'center', fontSize: '18px', color: '#666' }}>
        Загрузка...
      </div>
    );
  }

  // 1) Публичные страницы (только логин)
  if (isPublic) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/privacy-policy" element={<PrivacyPolicy />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  // 2) platform_admin не должен попадать в /app
  const isPlatform = location.pathname.startsWith('/platform');
  if (isAuthenticated && user?.role === 'platform_admin' && !isPlatform) {
    return <Navigate to="/platform" replace />;
  }

  // 3) Платформенная админка
  if (isPlatform) {
    return (
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route
            path="/platform"
            element={
              <PrivateRoute role="platform_admin">
                <PlatformPage />
              </PrivateRoute>
            }
          />
          <Route
            path="/platform/audit"
            element={
              <PrivateRoute role="platform_admin">
                <PlatformAuditLogPage />
              </PrivateRoute>
            }
          />
          <Route path="*" element={<Navigate to="/platform" replace />} />
        </Routes>
      </Suspense>
    );
  }

  // 4) Защищённая зона /app/*
  const appClass = impersonation ? 'app app--impersonation' : 'app';

  return (
    <div className={appClass}>
      <Header />
      <main
        className={`app-main${
          location.pathname.startsWith('/app/chats') ? ' app-main--chat' : ''
        }`}
      >
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/app" element={<PrivateRoute><HomePage /></PrivateRoute>} />
            <Route path="/app/courses" element={<PrivateRoute><CoursesPage /></PrivateRoute>} />
            <Route path="/app/chats/*" element={<PrivateRoute><ChatsPage /></PrivateRoute>} />
            <Route path="/app/schedule" element={<PrivateRoute><SchedulePage /></PrivateRoute>} />
            <Route path="/app/profile" element={<PrivateRoute><ProfilePage /></PrivateRoute>} />
            <Route path="/app/teacher/groups" element={<PrivateRoute><TeacherGroupsPage /></PrivateRoute>} />
            <Route path="/app/inventory" element={<PrivateRoute role="teacher"><InventoryPage /></PrivateRoute>} />
            <Route path="*" element={<Navigate to={isAuthenticated ? "/app" : "/login"} replace />} />
          </Routes>
        </Suspense>
      </main>
      <BottomNav />
      {isAuthenticated && user && !user.hasConsented && <ConsentModal />}
    </div>
  );
}

export default App;