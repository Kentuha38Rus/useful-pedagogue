import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { useSelector } from 'react-redux';
import PhosphorIcon from '../icons/PhosphorIcon';
import styles from './BottomNav.module.scss';

const BottomNav = () => {
  const { user } = useSelector((state) => state.auth);
  const unreadTotal = useSelector((state) => state.chat.unreadTotal);
  const [runner, setRunner] = useState(0);

  // Общее число непрочитанных сообщений (не диалогов)
  const chatBadge = unreadTotal > 99 ? '99+' : unreadTotal;

  let navItems = [];
  if (user?.role === 'teacher') {
    navItems = [
      { to: '/app', label: 'Главная', icon: 'houseLine', end: true },
      { to: '/app/teacher/groups', label: 'Группы', icon: 'personSimpleRun' },
      { to: '/app/chats', label: 'Чаты', icon: 'chat', badge: chatBadge },
      { to: '/app/inventory', label: 'Имущество', icon: 'bookBookmark' },
      { to: '/app/profile', label: 'Профиль', icon: 'user' },
    ];
  } else {
    navItems = [
      { to: '/app', label: 'Главная', icon: 'houseLine', end: true },
      { to: '/app/courses', label: 'Курсы', icon: 'bookBookmark' },
      { to: '/app/chats', label: 'Чаты', icon: 'chat', badge: chatBadge },
      { to: '/app/schedule', label: 'Расписание', icon: 'calendar' },
      { to: '/app/profile', label: 'Профиль', icon: 'user' },
    ];
  }

  const handleNavClick = (item) => {
    // Человечек «оживает» именно при клике по своей иконке.
    if (item.icon === 'personSimpleRun') {
      setRunner(Date.now());
    }
  };

  return (
    <nav className={styles.bottomNav}>
      {navItems.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          onClick={() => handleNavClick(item)}
          className={({ isActive }) =>
            `${styles.link} ${isActive ? styles.active : ''}`
          }
          end={item.end}
        >
          <span className={styles.icon}>
            <PhosphorIcon name={item.icon} />
          </span>
          <span className={styles.label}>{item.label}</span>
          {item.badge > 0 && <span className={styles.badge}>{item.badge}</span>}
        </NavLink>
      ))}

      {runner > 0 && (
        <span
          key={runner}
          className={styles.runner}
          onAnimationEnd={() => setRunner(0)}
          aria-hidden="true"
        >
          <PhosphorIcon name="personSimpleRun" />
        </span>
      )}
    </nav>
  );
};

export default BottomNav;
