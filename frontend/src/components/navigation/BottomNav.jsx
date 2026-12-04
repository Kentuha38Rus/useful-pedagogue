import React, { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';
import PhosphorIcon from '../icons/PhosphorIcon';
import RunnerIcon from '../icons/RunnerIcon';
import ClimbingRunner from './ClimbingRunner';
import styles from './BottomNav.module.scss';

const buildClimbPoints = (start, end) => {
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const viewportBottom = viewportHeight;

  const candidates = [
    ...document.querySelectorAll(
      'main button, main h1, main h2, main [class*="calendar"], main [class*="lesson"], main [class*="card"]'
    ),
  ]
    .map((element) => ({ element, rect: element.getBoundingClientRect() }))
    .filter(
      ({ rect }) =>
        rect.width > 45 &&
        rect.height > 18 &&
        rect.top > end.y + 24 &&
        rect.bottom < start.y - 20 &&
        rect.bottom > 0 &&
        rect.top < viewportBottom
    )
    .sort((a, b) => b.rect.top - a.rect.top);

  const selected = [];
  let lastY = start.y;

  for (const candidate of candidates) {
    if (selected.length >= 3) break;
    if (candidate.rect.top > lastY - 45) continue;

    const x =
      candidate.rect.left +
      candidate.rect.width * (selected.length % 2 === 0 ? 0.7 : 0.3);
    selected.push({
      x: Math.min(viewportWidth - 28, Math.max(28, x)),
      y: candidate.rect.top,
    });
    lastY = candidate.rect.top;
  }

  // Если подходящих элементов мало — дорисовываем зигзаг.
  while (selected.length < 3) {
    const step = selected.length + 1;
    const progress = step / 4;
    selected.push({
      x: step % 2 === 0 ? viewportWidth * 0.72 : viewportWidth * 0.25,
      y: start.y + (end.y - start.y) * progress,
    });
  }

  selected.sort((a, b) => b.y - a.y);
  return [start, ...selected, end];
};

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

  const isSchedule = location.pathname === '/app/schedule';
  const [adventure, setAdventure] = useState(null);

  const startAdventure = useCallback(() => {
    const navRunner = runnerRef.current;
    const logo = document.querySelector('[data-brand-logo]');
    if (!navRunner || !logo) return;

    const navRect = navRunner.getBoundingClientRect();
    const logoRect = logo.getBoundingClientRect();
    if (!navRect.width || !logoRect.width) return;

    const start = {
      x: navRect.left + navRect.width / 2,
      y: navRect.bottom,
    };
    // Буква L — последняя в логотипе; садимся на её нижнюю перекладину.
    const end = {
      x: logoRect.left + logoRect.width * 0.965,
      y: logoRect.top + logoRect.height * 0.84 + 8,
    };

    setAdventure({ points: buildClimbPoints(start, end) });
  }, []);

  useEffect(() => {
    if (!isSchedule || adventure) return undefined;

    let timer;
    const resetIdleTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(startAdventure, 10000);
    };

    resetIdleTimer();
    const events = ['pointerdown', 'keydown', 'touchstart', 'scroll', 'wheel'];
    events.forEach((event) =>
      window.addEventListener(event, resetIdleTimer, { passive: true })
    );

    return () => {
      clearTimeout(timer);
      events.forEach((event) =>
        window.removeEventListener(event, resetIdleTimer, { passive: true })
      );
    };
  }, [isSchedule, adventure, startAdventure]);

  useEffect(() => {
    if (!isSchedule && adventure) setAdventure(null);
  }, [isSchedule, adventure]);

  return (
    <>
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
              <PhosphorIcon
                name={item.icon}
                color={index === coloredIndex ? '#A9C9EA' : '#3F4A56'}
              />
            </span>
            <span className={styles.label}>{item.label}</span>
            {item.badge > 0 && (
              <span className={styles.badge}>{item.badge}</span>
            )}
          </NavLink>
        ))}

        <span
          ref={runnerRef}
          className={`${styles.runner} ${running ? styles.running : ''}`}
          style={{
            left: `${positionRef.current}%`,
            visibility: adventure ? 'hidden' : 'visible',
          }}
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

      {adventure && (
        <ClimbingRunner
          points={adventure.points}
          onDone={() => setAdventure(null)}
        />
      )}
    </>
  );
};

export default BottomNav;
