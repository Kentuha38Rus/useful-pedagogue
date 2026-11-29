import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import ErrorBoundary from '../common/ErrorBoundary';
import {
  finishTrainingSession,
  isTrainingMode,
} from '../../utils/training';

// Заголовок в мобильной шапке — по адресу страницы
const TITLES = {
  '/': 'Дашборд',
  '/users': 'Пользователи',
  '/groups': 'Группы',
  '/courses': 'Курсы',
  '/payments': 'Платежи',
  '/salary': 'Зарплата',
  '/chats': 'Чаты',
  '/branches': 'Филиалы',
  '/inventory': 'Имущество',
  '/finance': 'Финансы',
  '/settings': 'Настройки',
  '/training': 'Обучение',
};

const getTitle = (pathname) => {
  if (TITLES[pathname]) return TITLES[pathname];
  if (pathname.startsWith('/chats')) return 'Чаты';
  return 'Админ-панель';
};

const AdminLayout = ({ children }) => {
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [trainingMode, setTrainingMode] = useState(isTrainingMode());

  useEffect(() => {
    setTrainingMode(isTrainingMode());
  }, [location.pathname]);

  const handleFinishTraining = async () => {
    if (
      !window.confirm(
        'Завершить обучение? Тестовый центр и все тестовые данные будут удалены.'
      )
    ) {
      return;
    }
    try {
      await finishTrainingSession();
    } catch (e) {
      window.alert('Не удалось завершить обучение. Попробуйте ещё раз.');
    }
  };

  // При переходе на другой раздел меню на телефоне закрывается
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // Обучение может попросить открыть или закрыть меню (например, на телефоне)
  useEffect(() => {
    const openMenu = () => setMenuOpen(true);
    const closeMenu = () => setMenuOpen(false);
    window.addEventListener('admin-tour:open-menu', openMenu);
    window.addEventListener('admin-tour:close-menu', closeMenu);
    return () => {
      window.removeEventListener('admin-tour:open-menu', openMenu);
      window.removeEventListener('admin-tour:close-menu', closeMenu);
    };
  }, []);

  // Закрытие меню клавишей Esc
  useEffect(() => {
    if (!menuOpen) return undefined;

    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  return (
    <div className="admin-shell">
      <header className="mobile-bar">
        <button
          type="button"
          className="mobile-bar__menu"
          aria-label="Открыть меню"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
        >
          ☰
        </button>
        <div className="mobile-bar__title">{getTitle(location.pathname)}</div>
      </header>

      <Sidebar isOpen={menuOpen} onNavigate={() => setMenuOpen(false)} />

      {menuOpen && (
        <div
          className="sidebar-overlay"
          onClick={() => setMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      <main className="admin-content">
        {trainingMode && (
          <div
            style={{
              marginBottom: 14,
              borderRadius: 10,
              background: 'linear-gradient(90deg, #f59e0b 0%, #ef4444 100%)',
              color: '#fff',
              padding: '10px 16px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            <span>
              🧪 Тестовый центр — обучение. Данные не влияют на реальный центр.
            </span>
            <button
              type="button"
              onClick={handleFinishTraining}
              style={{
                border: 'none',
                borderRadius: 8,
                padding: '8px 14px',
                background: '#fff',
                color: '#b45309',
                fontWeight: 700,
                cursor: 'pointer',
                fontSize: 13,
              }}
            >
              Завершить обучение и перейти в реальный центр
            </button>
          </div>
        )}

        <ErrorBoundary>{children}</ErrorBoundary>
      </main>
    </div>
  );
};

export default AdminLayout;
