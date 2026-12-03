import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';
import PhosphorIcon from '../icons/PhosphorIcon';
import styles from './BottomNav.module.scss';

const BottomNav = () => {
  const { user } = useSelector((state) => state.auth);
  const unreadTotal = useSelector((state) => state.chat.unreadTotal);
  const location = useLocation();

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
  const targetIndex = activeIndex >= 0 ? activeIndex : 0;

  // Человечек живёт в меню постоянно. При смене раздела он перебегает
  // к новой иконке и остаётся стоять над ней.
  const [runnerIndex, setRunnerIndex] = useState(targetIndex);
  const [running, setRunning] = useState(false);
  const previousTarget = useRef(targetIndex);

  useEffect(() => {
    if (previousTarget.current === targetIndex) return undefined;

    previousTarget.current = targetIndex;
    setRunnerIndex(targetIndex);
    setRunning(true);

    const timer = setTimeout(() => setRunning(false), 650);
    return () => clearTimeout(timer);
  }, [targetIndex]);

  const centerOf = (index) => ((index + 0.5) / navItems.length) * 100;

  return (
    <nav className={styles.bottomNav}>
      {navItems.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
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

      <span
        className={`${styles.runner} ${running ? styles.running : ''}`}
        style={{ left: `${centerOf(runnerIndex)}%` }}
        aria-hidden="true"
      >
        <span className={styles.runnerBody}>
          <PhosphorIcon name="personSimpleRun" />
        </span>
      </span>
    </nav>
  );
};

export default BottomNav;
