import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { logout } from '../../store/slices/authSlice';
import Button from '../common/Button';
import PushToggle from './PushToggle';
import TourToggle from './TourToggle';
import brandLogoNoU from '../../assets/images/brand-logo-no-u.webp';
import brandULayer from '../../assets/images/brand-u-layer.webp';

const Sidebar = ({ isOpen = false, onNavigate }) => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const unreadTotal = useSelector((state) => state.chat?.unreadTotal || 0);

  const handleLogout = () => {
    dispatch(logout());
    navigate('/login');
  };

  const navItems = [
    { to: '/', label: 'Информационная панель' },
    { to: '/users', label: 'Пользователи' },
    { to: '/groups', label: 'Группы' },
    { to: '/courses', label: 'Курсы' },
    { to: '/finance', label: '💰 Финансы' },
    { to: '/inventory', label: '📦 Имущество' },
    { to: '/branches', label: '🏢 Филиалы' },
    { to: '/salary', label: '💰 Зарплата' },
    { to: '/chats', label: '💬 Чаты', badge: unreadTotal },
    { to: '/settings', label: '⚙️ Настройки' },
    { to: '/training', label: '🎓 Обучение' },
  ];

  return (
    <div
      className={`admin-sidebar${isOpen ? ' is-open' : ''}`}
      style={{
        backgroundColor: '#2c3e50',
        color: 'white',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div
        style={{
          background: '#fff',
          borderRadius: 12,
          padding: '8px 10px',
          margin: '0 16px 20px',
          display: 'flex',
          justifyContent: 'center',
        }}
      >
        <div className="admin-brand-logo">
          <img src={brandLogoNoU} alt="Juurnal" />
          <img
            src={brandULayer}
            alt=""
            className="admin-brand-logo__u"
            aria-hidden="true"
          />
        </div>
      </div>
      <nav style={{ flex: 1 }}>
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            onClick={onNavigate}
            style={({ isActive }) => ({
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '12px 20px',
              color: 'white',
              textDecoration: 'none',
              backgroundColor: isActive ? '#34495e' : 'transparent',
              borderLeft: isActive ? '4px solid #4A90E2' : '4px solid transparent',
            })}
          >
            <span>{item.label}</span>
            {item.badge > 0 && (
              <span
                style={{
                  minWidth: 20,
                  height: 20,
                  padding: '0 6px',
                  borderRadius: 10,
                  background: '#ef4444',
                  color: '#fff',
                  fontSize: 11,
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {item.badge}
              </span>
            )}
          </NavLink>
        ))}
      </nav>
      <TourToggle />
      <PushToggle />
      <div style={{ padding: '20px' }}>
        <Button variant="danger" onClick={handleLogout} style={{ width: '100%' }}>
          Выйти
        </Button>
      </div>
    </div>
  );
};

export default Sidebar;