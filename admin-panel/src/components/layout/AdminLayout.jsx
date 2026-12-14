import React, { Suspense, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import ErrorBoundary from '../common/ErrorBoundary';
import PhosphorIcon from '../common/PhosphorIcon';

// Заголовок в мобильной шапке — по адресу страницы
const TITLES = {
  '/': 'Информационная панель',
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
  '/consents': 'Реестр согласий',
  '/audit-logs': 'Журнал действий',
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
          <PhosphorIcon name="list" size={22} color="#A9C9EA" />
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
        <ErrorBoundary>
          <Suspense
            fallback={
              <div style={{ padding: 20, textAlign: 'center', color: '#64748b' }}>
                Загрузка...
              </div>
            }
          >
            {children}
          </Suspense>
        </ErrorBoundary>
      </main>
    </div>
  );
};

export default AdminLayout;
