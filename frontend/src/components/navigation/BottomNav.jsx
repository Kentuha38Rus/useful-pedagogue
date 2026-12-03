import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';
import PhosphorIcon from '../icons/PhosphorIcon';
import RunnerIcon from '../icons/RunnerIcon';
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

  const centerOf = (index) => ((index + 0.5) / navItems.length) * 100;

  const [coloredIndex, setColoredIndex] = useState(targetIndex);
  const [running, setRunning] = useState(false);
  const [ducking, setDucking] = useState(false);
  const runnerRef = useRef(null);
  const motionRef = useRef(null);
  const initialSide = targetIndex === navItems.length - 1 ? -1 : 1;
  const positionRef = useRef(centerOf(targetIndex) + initialSide * 7);
  const velocityRef = useRef(0);
  const phaseRef = useRef(0);
  const facingRef = useRef(1);
  const sideRef = useRef(initialSide);
  const duckingRef = useRef(false);

  useEffect(() => {
    const center = centerOf(targetIndex);
    let side = center >= positionRef.current ? 1 : -1;

    // У крайних иконок человечек стоит с внутренней стороны меню.
    if (targetIndex === 0) side = 1;
    else if (targetIndex === navItems.length - 1) side = -1;
    sideRef.current = side;

    const target = center + side * 7;
    const distance = target - positionRef.current;

    // Если человечек уже стоит рядом — просто фиксируем цвет.
    if (Math.abs(distance) < 0.05) {
      setColoredIndex(targetIndex);
      setRunning(false);
      setDucking(false);
      return undefined;
    }

    setColoredIndex(null);
    setDucking(false);
    duckingRef.current = false;

    const reduceMotion = window.matchMedia?.(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    if (reduceMotion) {
      facingRef.current = distance > 0 ? 1 : -1;
      positionRef.current = target;
      velocityRef.current = 0;
      duckingRef.current = false;
      setDucking(false);
      if (runnerRef.current) {
        runnerRef.current.style.left = `${target}%`;
        runnerRef.current.style.transform = `translateX(-50%) scaleX(${facingRef.current})`;
      }
      setColoredIndex(targetIndex);
      setRunning(false);
      return undefined;
    }

    setRunning(true);

    const stiffness = 110; // жёсткость «пружины» к цели
    const damping = 21; // демпфер: гасит колебания
    const maxSpeed = 140; // %/с
    const maxAccel = 2200; // %/с²
    let lastTime = performance.now();
    let rafId = 0;

    const tick = (now) => {
      const dt = Math.min((now - lastTime) / 1000, 0.032);
      lastTime = now;

      const currentTarget =
        centerOf(targetIndex) + sideRef.current * 7;
      const dx = currentTarget - positionRef.current;

      // Физика пружины с демпфером: разгон, инерция и мягкое торможение.
      const springForce = stiffness * dx - damping * velocityRef.current;
      const accel = Math.max(
        -maxAccel,
        Math.min(maxAccel, springForce)
      );
      velocityRef.current = Math.max(
        -maxSpeed,
        Math.min(maxSpeed, velocityRef.current + accel * dt)
      );
      positionRef.current += velocityRef.current * dt;

      // Шаг: чем быстрее бег, тем чаще покачивание.
      phaseRef.current += (Math.abs(velocityRef.current) * dt) / 8;
      const bob = Math.abs(Math.sin(phaseRef.current * Math.PI)) * 3.2;
      const lean = Math.max(
        -9,
        Math.min(9, (velocityRef.current / maxSpeed) * 9)
      );

      if (runnerRef.current) {
        if (Math.abs(velocityRef.current) > 0.1) {
          facingRef.current = velocityRef.current < 0 ? -1 : 1;
        }
        runnerRef.current.style.left = `${positionRef.current}%`;
        runnerRef.current.style.transform = `translateX(-50%) scaleX(${facingRef.current})`;
      }
      if (motionRef.current) {
        motionRef.current.style.transform = `translateY(${-bob}px) rotate(${lean}deg)`;
      }

      // Под иконками человечек проходит «подкатом»: пригибается
      // и проскальзывает под ними.
      const nearestIcon = Math.min(
        ...navItems.map((_, index) =>
          Math.abs(positionRef.current - centerOf(index))
        )
      );
      const shouldDuck = nearestIcon < 3.6;
      if (shouldDuck !== duckingRef.current) {
        duckingRef.current = shouldDuck;
        setDucking(shouldDuck);
      }

      const arrived =
        Math.abs(currentTarget - positionRef.current) < 0.05 &&
        Math.abs(velocityRef.current) < 0.5;

      if (arrived) {
        positionRef.current = currentTarget;
        velocityRef.current = 0;
        duckingRef.current = false;
        setDucking(false);
        if (runnerRef.current) {
          runnerRef.current.style.left = `${currentTarget}%`;
          runnerRef.current.style.transform = `translateX(-50%) scaleX(${facingRef.current})`;
        }
        if (motionRef.current) {
          motionRef.current.style.transform = 'translateY(0) rotate(0deg)';
        }
        setRunning(false);
        setColoredIndex(targetIndex);
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [targetIndex]);

  return (
    <nav className={styles.bottomNav}>
      {navItems.map((item, index) => (
        <NavLink
          key={item.to}
          to={item.to}
          className={({ isActive }) =>
            `${styles.link} ${isActive ? styles.active : ''} ${
              index === coloredIndex ? styles.colored : ''
            }`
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
        ref={runnerRef}
        className={`${styles.runner} ${running ? styles.running : ''}`}
        style={{ left: `${positionRef.current}%` }}
        aria-hidden="true"
      >
        <span ref={motionRef} className={styles.runnerMotion}>
          <span
            className={`${styles.runnerDuck} ${
              ducking ? styles.ducking : ''
            }`}
          >
            <span className={styles.runnerBody}>
              <RunnerIcon running={running} />
            </span>
          </span>
        </span>
      </span>
    </nav>
  );
};

export default BottomNav;
