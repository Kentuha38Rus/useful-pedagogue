import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { logout } from '../../store/slices/authSlice';
import Button from '../common/Button';
import PhosphorIcon from '../common/PhosphorIcon';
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
    { to: '/', label: 'Информационная панель', icon: 'squaresFour' },
    { to: '/users', label: 'Пользователи', icon: 'usersThree' },
    { to: '/groups', label: 'Группы', icon: 'users' },
    { to: '/courses', label: 'Курсы', icon: 'books' },
    { to: '/finance', label: 'Финансы', icon: 'wallet' },
    { to: '/inventory', label: 'Имущество', icon: 'package' },
    { to: '/branches', label: 'Филиалы', icon: 'buildings' },
    { to: '/salary', label: 'Зарплата', icon: 'money' },
    { to: '/chats', label: 'Чаты', icon: 'chatsCircle', badge: unreadTotal },
    { to: '/settings', label: 'Настройки', icon: 'gearSix' },
    { to: '/consents', label: 'Реестр согласий', icon: 'checkCircle' },
    { to: '/audit-logs', label: 'Журнал действий', icon: 'clock' },
    { to: '/training', label: 'Обучение', icon: 'graduationCap' },
  ];

  return (
    <div
      className={`admin-sidebar${isOpen ? ' is-open' : ''}`}
      style={{
        backgroundColor: '#3F4A56',
        color: '#A9C9EA',
        borderRight: '1px solid #2c3e50',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div
        style={{
          background: '#fff',
          border: '1px solid #dbe4ef',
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
              gap: 10,
              padding: '11px 16px',
              color: '#A9C9EA',
              fontWeight: isActive ? 700 : 500,
              textDecoration: 'none',
              backgroundColor: isActive ? '#2c3e50' : 'transparent',
              borderLeft: isActive
                ? '3px solid #A9C9EA'
                : '3px solid transparent',
            })}
          >
            <span
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                minWidth: 0,
              }}
            >
              <PhosphorIcon
                name={item.icon}
                size={21}
                color="#A9C9EA"
                style={{ flexShrink: 0 }}
              />
              <span>{item.label}</span>
            </span>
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
        <Button
          variant="danger"
          onClick={handleLogout}
          style={{ width: '100%' }}
        >
          Выйти
        </Button>
      </div>
    </div>
  );
};

export default Sidebar;
