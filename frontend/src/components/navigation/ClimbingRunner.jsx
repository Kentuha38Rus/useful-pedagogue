import React, { useEffect, useRef, useState } from 'react';
import RunnerIcon from '../icons/RunnerIcon';
import styles from './ClimbingRunner.module.scss';

/**
 * Четыре прыжка по элементам страницы:
 * приседание → прыжок по дуге → приземление.
 * В конце человечек садится на букву L и болтает ногами.
 */
const ClimbingRunner = ({ points, onDone }) => {
  const [jumpIndex, setJumpIndex] = useState(0);
  const [phase, setPhase] = useState('crouch');
  const [position, setPosition] = useState(points[0]);
  const fallTimer = useRef(null);

  useEffect(() => {
    if (phase === 'falling' || phase === 'sitting') return undefined;

    if (phase === 'crouch') {
      const timer = setTimeout(() => setPhase('air'), 150);
      return () => clearTimeout(timer);
    }

    if (phase === 'landing') {
      const timer = setTimeout(() => {
        if (jumpIndex >= points.length - 2) {
          setPhase('sitting');
        } else {
          setJumpIndex((value) => value + 1);
          setPhase('crouch');
        }
      }, 120);
      return () => clearTimeout(timer);
    }

    if (phase === 'air') {
      const from = points[jumpIndex];
      const to = points[jumpIndex + 1];
      if (!from || !to) {
        setPhase('sitting');
        return undefined;
      }

      const duration = 480;
      const arcHeight = Math.min(
        100,
        Math.max(38, Math.abs(to.y - from.y) * 0.32)
      );
      let rafId = 0;
      let startedAt = 0;

      const tick = (now) => {
        if (!startedAt) startedAt = now;
        const progress = Math.min(1, (now - startedAt) / duration);
        // Плавный разгон и торможение по горизонтали.
        const eased =
          progress < 0.5
            ? 2 * progress * progress
            : 1 - Math.pow(-2 * progress + 2, 2) / 2;

        const x = from.x + (to.x - from.x) * eased;
        // Полёт по параболе: вверх и обратно вниз.
        const y =
          from.y +
          (to.y - from.y) * eased -
          Math.sin(Math.PI * progress) * arcHeight;

        setPosition({ x, y });

        if (progress < 1) {
          rafId = requestAnimationFrame(tick);
        } else {
          setPosition(to);
          setPhase('landing');
        }
      };

      rafId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafId);
    }

    return undefined;
  }, [phase, jumpIndex, points]);

  useEffect(() => {
    const handlePointerDown = () => {
      if (phase === 'falling') return;

      setPhase('falling');
      setPosition(points[0]);
      fallTimer.current = setTimeout(() => {
        if (onDone) onDone();
      }, 680);
    };

    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('touchstart', handlePointerDown, {
      capture: true,
      passive: true,
    });

    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('touchstart', handlePointerDown, true);
    };
  }, [phase, points, onDone]);

  useEffect(
    () => () => {
      if (fallTimer.current) clearTimeout(fallTimer.current);
    },
    []
  );

  return (
    <div
      className={`${styles.climber} ${
        phase === 'falling' ? styles.falling : ''
      }`}
      style={{ left: `${position.x}px`, top: `${position.y}px` }}
      aria-hidden="true"
    >
      <span className={`${styles.jumper} ${styles[phase] || ''}`}>
        <RunnerIcon
          jumping={
            phase === 'crouch' || phase === 'air' || phase === 'landing'
          }
          sitting={phase === 'sitting'}
        />
      </span>
    </div>
  );
};

export default ClimbingRunner;
