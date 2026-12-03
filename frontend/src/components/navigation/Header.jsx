import React, { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import styles from './Header.module.scss';
import turtleIcon from '../../assets/images/brand-logo-no-u.webp';
import turtleIconU from '../../assets/images/brand-u-layer.webp';
import {
  getImpersonation,
  stopImpersonation,
} from '../../utils/impersonation';

const Header = () => {
  const { user, tenant, isPlatformAdmin } = useSelector((state) => state.auth);
  const [impersonation, setImpersonation] = useState(getImpersonation());

  // localStorage — источник истины; синхронизируем при смене user.
  useEffect(() => {
    setImpersonation(getImpersonation());
  }, [user]);

  const handleStopImpersonation = () => {
    stopImpersonation();
    setImpersonation(null);
    // Выходим в платформенную панель. loadUser перезагрузит контекст.
    window.location.href = '/platform';
  };

  const inImpersonation = !!impersonation;

  // Название в хедере:
  //   - имперсонация: название школы (tenant.name, приходит из getMe)
  //   - platform_admin без имперсонации: «Платформа»
  //   - обычный пользователь: tenant.name
  //   - fallback: бренд продукта
  let brandTitle;
  if (inImpersonation) {
    brandTitle = tenant?.name || impersonation.name || 'Школа';
  } else if (isPlatformAdmin) {
    brandTitle = 'Платформа';
  } else {
    brandTitle = tenant?.name || 'Juurnal';
  }

  const tenantLabel = isPlatformAdmin && !inImpersonation ? 'Juurnal' : 'Центр';

  return (
    <>
      <header className={styles.header}>
        <div className={styles.brandLogo} data-brand-logo aria-label="Juurnal">
          <img src={turtleIcon} alt="Juurnal" />
          <img
            src={turtleIconU}
            alt=""
            aria-hidden="true"
            className={styles.brandLogoU}
          />
        </div>
        <div className={styles.tenant}>
          <span className={styles.tenantLabel}>{tenantLabel}</span>
          <span className={styles.tenantName} title={brandTitle}>
            {brandTitle}
          </span>
        </div>
        {isPlatformAdmin && !inImpersonation && (
          <Link to="/platform" className={styles.platformLink}>
            Панель
          </Link>
        )}
        {user && <span className={styles.userName}>{user.name}</span>}
      </header>

      {inImpersonation && (
        <div className={styles.impersonationBanner}>
          <span>
            🎭 Режим имперсонации:{' '}
            <strong>{impersonation.name || tenant?.name || 'Тенант'}</strong>
          </span>
          <button
            type="button"
            className={styles.exitImpersonation}
            onClick={handleStopImpersonation}
          >
            Выйти
          </button>
        </div>
      )}
    </>
  );
};

export default Header;