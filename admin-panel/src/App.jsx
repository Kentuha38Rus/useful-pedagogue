import React, { useEffect } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import AppRouter from './router';
import { loadUser, forceInitialized } from './store/slices/authSlice';
import { initSocket, fetchDialogs } from './store/slices/chatSlice';
import { TourProvider } from './tour/TourProvider';
import ErrorBoundary from './components/common/ErrorBoundary';
import './App.css';

function App() {
  const dispatch = useDispatch();
  const { user, loading, initialized, isAuthenticated } = useSelector(
    (state) => state.auth
  );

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

  // Если браузер остался в тестовом центре — возвращаем реальную сессию
  useEffect(() => {
    const realToken = localStorage.getItem('trainingRealToken');
    if (!realToken) return;

    const trainingToken = localStorage.getItem('token');
    const apiBase = import.meta.env.VITE_API_URL || '/api';

    const restore = async () => {
      try {
        if (trainingToken) {
          await fetch(`${apiBase}/training/finish`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${trainingToken}` },
          });
        }
      } catch (_) {
        /* тестовый центр мог быть уже удалён */
      }
      localStorage.setItem('token', realToken);
      localStorage.removeItem('adminTrainingMode');
      localStorage.removeItem('trainingRealToken');
      localStorage.removeItem('trainingRealUserId');
      window.location.replace('/');
    };

    restore();
  }, []);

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