import React, { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';
import PhosphorIcon from '../icons/PhosphorIcon';
import styles from './BottomNav.module.scss';

const BottomNav = () => {
  const { user } = useSelector((state) => state.auth);
  const unreadTotal = useSelector((state) => state.chat.unreadTotal);
  const location = useLocation();
  const [runner, setRunner] = useState(null);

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

  const activeIndex = navItems.findIndex((item) =>
    item.end
      ? location.pathname === item.to
      : location.pathname.startsWith(item.to)
  );

  const centerOf = (index) => ((index + 0.5) / navItems.length) * 100;

  const handleNavClick = (targetIndex) => {
    const startIndex = activeIndex >= 0 ? activeIndex : 0;
    setRunner({
      key: `${Date.now()}-${targetIndex}`,
      start: centerOf(startIndex),
      end: centerOf(targetIndex),
    });
  };

  return (
    <nav className={styles.bottomNav}>
      {navItems.map((item, index) => (
        <NavLink
          key={item.to}
          to={item.to}
          onClick={() => handleNavClick(index)}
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

      {runner && (
        <span
          key={runner.key}
          className={styles.runner}
          style={{
            '--runner-start': `${runner.start}%`,
            '--runner-end': `${runner.end}%`,
          }}
          onAnimationEnd={() => setRunner(null)}
          aria-hidden="true"
        >
          <PhosphorIcon name="personSimpleRun" />
        </span>
      )}
    </nav>
  );
};

export default BottomNav;
