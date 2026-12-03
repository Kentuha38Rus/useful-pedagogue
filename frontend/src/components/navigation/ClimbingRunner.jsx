import React, { useEffect, useRef, useState } from 'react';
import RunnerIcon from '../icons/RunnerIcon';
import styles from './ClimbingRunner.module.scss';

/**
 * Путешествие человечка по странице расписания:
 * поднимается по элементам, садится на букву L и болтает ногами.
 * Любой клик роняет его обратно в меню.
 */
const ClimbingRunner = ({ points, onDone }) => {
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState('climbing');
  const [position, setPosition] = useState(points[0]);
  const fallTimer = useRef(null);

  useEffect(() => {
    if (phase !== 'climbing') return undefined;

    if (index >= points.length - 1) {
      const settle = setTimeout(() => setPhase('sitting'), 420);
      return () => clearTimeout(settle);
    }

    const step = setTimeout(() => {
      const next = index + 1;
      setIndex(next);
      setPosition(points[next]);
    }, 520);

    return () => clearTimeout(step);
  }, [index, phase, points]);

  useEffect(() => {
    const handlePointerDown = () => {
      if (phase === 'falling') return;

      setPhase('falling');
      setPosition(points[0]);
      fallTimer.current = setTimeout(() => {
        if (onDone) onDone();
      }, 680);
    };

    // capture: ловим клик раньше кнопок и ссылок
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
      } ${phase === 'sitting' ? styles.sitting : ''}`}
      style={{ left: `${position.x}px`, top: `${position.y}px` }}
      aria-hidden="true"
    >
      <RunnerIcon
        running={phase === 'climbing'}
        sitting={phase === 'sitting'}
      />
    </div>
  );
};

export default ClimbingRunner;
