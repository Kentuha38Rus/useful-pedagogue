import React, { useEffect, useRef } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import AppRouter from './router';
import { loadUser, forceInitialized } from './store/slices/authSlice';
import { initSocket, fetchDialogs } from './store/slices/chatSlice';
import { TourProvider } from './tour/TourProvider';
import ErrorBoundary from './components/common/ErrorBoundary';
import {
  isTrainingDone,
  isTrainingMode,
  startTrainingSession,
} from './utils/training';
import './App.css';

function App() {
  const dispatch = useDispatch();
  const { user, loading, initialized, isAuthenticated } = useSelector(
    (state) => state.auth
  );
  const autoTrainingRef = useRef(false);

  // Загрузка профиля
  useEffect(() => {
    // Если мы на странице логина — не пытаемся загружать профиль,
    // иначе старый токен вызовет 401 Unauthorized.
    if (window.location.pathname === '/login') return;

    const token = localStorage.getItem('token');
    if (token && !user && !loading && !initialized) {
      dispatch(loadUser());
    }

    const timer = setTimeout(() => {
      if (!initialized) {
        console.warn('⚠️ LoadUser timeout – force initialized');
        dispatch(forceInitialized());
      }
    }, 5000);

    return () => clearTimeout(timer);
  }, [dispatch, user, loading, initialized]);

  // Инициализация чата после появления user
  useEffect(() => {
    if (!isAuthenticated || !user?.id) return;
    dispatch(initSocket());
    dispatch(fetchDialogs());
  }, [dispatch, isAuthenticated, user?.id]);

  // Первый вход администратора: открываем тестовый центр для обучения
  useEffect(() => {
    if (!isAuthenticated || !user?.id || user.role !== 'admin') return;
    if (isTrainingMode()) return;
    if (isTrainingDone(user.id)) return;
    if (autoTrainingRef.current) return;

    const triedKey = `trainingAutoTried:${user.id}`;
    if (sessionStorage.getItem(triedKey)) return;

    autoTrainingRef.current = true;
    sessionStorage.setItem(triedKey, '1');

    startTrainingSession()
      .then(() => window.location.reload())
      .catch(() => {
        // Если не получилось — работаем в обычном режиме, без блокировки
      });
  }, [isAuthenticated, user?.id, user?.role]);

  return (
    <BrowserRouter>
      <ErrorBoundary>
        <TourProvider>
          <AppRouter />
        </TourProvider>
      </ErrorBoundary>
    </BrowserRouter>
  );
}

export default App;