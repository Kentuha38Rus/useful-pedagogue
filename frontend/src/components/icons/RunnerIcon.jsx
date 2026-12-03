import React from 'react';
import styles from './RunnerIcon.module.scss';

/**
 * Маленький бегун с подвижными ногами и руками.
 * Координаты заданы в viewBox 64×64, поэтому конечности можно
 * вращать вокруг суставов независимо от размера иконки.
 */
const RunnerIcon = ({ running = false }) => (
  <svg
    viewBox="0 0 64 64"
    className={`${styles.runner} ${running ? styles.running : ''}`}
    aria-hidden="true"
    focusable="false"
  >
    {/* Дальняя рука */}
    <g className={styles.armBack}>
      <line className={styles.limb} x1="37" y1="20" x2="34" y2="28" />
      <g className={styles.forearmBack}>
        <line className={styles.limb} x1="34" y1="28" x2="32" y2="35" />
      </g>
    </g>

    {/* Дальняя нога */}
    <g className={styles.legBack}>
      <line className={styles.limb} x1="31" y1="36" x2="27" y2="46" />
      <g className={styles.shinBack}>
        <line className={styles.limb} x1="27" y1="46" x2="25" y2="57" />
        <line className={styles.shoe} x1="25" y1="57" x2="21" y2="58" />
      </g>
    </g>

    {/* Корпус и голова */}
    <line className={styles.torso} x1="37" y1="18" x2="31" y2="36" />
    <circle className={styles.head} cx="39" cy="11" r="5" />

    {/* Ближняя нога */}
    <g className={styles.legFront}>
      <line className={styles.limb} x1="31" y1="36" x2="35" y2="46" />
      <g className={styles.shinFront}>
        <line className={styles.limb} x1="35" y1="46" x2="37" y2="57" />
        <line className={styles.shoe} x1="37" y1="57" x2="41" y2="58" />
      </g>
    </g>

    {/* Ближняя рука */}
    <g className={styles.armFront}>
      <line className={styles.limb} x1="37" y1="20" x2="40" y2="28" />
      <g className={styles.forearmFront}>
        <line className={styles.limb} x1="40" y1="28" x2="41" y2="35" />
      </g>
    </g>
  </svg>
);

export default RunnerIcon;
