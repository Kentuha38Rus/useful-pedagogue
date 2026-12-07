import React, { useState, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  login,
  logout,
  setupTwoFactor,
  enableTwoFactor,
  verifyTwoFactor,
  recoveryTwoFactor,
} from '../../store/slices/authSlice';
import Button from '../../components/common/Button';
import Input from '../../components/common/Input';
import Card from '../../components/common/Card';
import EyeIcon from '../../components/common/EyeIcon';
import brandLogo from '../../assets/images/brand-logo.webp';
import styles from './Auth.module.scss';

const LoginPage = () => {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [phase, setPhase] = useState('credentials');
  const [challengeToken, setChallengeToken] = useState('');
  const [setupData, setSetupData] = useState(null);
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [holdNavigation, setHoldNavigation] = useState(false);

  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const tenantSlug = searchParams.get('tenant');

  const { loginLoading, error, isAuthenticated, isPlatformAdmin } = useSelector(
    (state) => state.auth
  );

  // На /login сбрасываем старую сессию, чтобы не «залипал» предыдущий аккаунт
  useEffect(() => {
    dispatch(logout());
  }, [dispatch]);

  useEffect(() => {
    if (isAuthenticated && !holdNavigation && phase !== 'recoveryCodes') {
      navigate(isPlatformAdmin ? '/platform' : '/app', { replace: true });
    }
  }, [isAuthenticated, isPlatformAdmin, holdNavigation, phase, navigate]);

  const beginTwoFactor = async (result) => {
    setChallengeToken(result.challengeToken);
    if (result.mode === 'setup') {
      const data = await dispatch(
        setupTwoFactor({ challengeToken: result.challengeToken })
      ).unwrap();
      setSetupData(data);
      setPhase('setup');
    } else {
      setPhase('code');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const result = await dispatch(login({ identifier, password })).unwrap();
      if (result?.requires2FA) {
        await beginTwoFactor(result);
      }
    } catch {
      // ошибка уже в state.error
    }
  };

  const handleCode = async (e) => {
    e.preventDefault();
    try {
      if (phase === 'setup') {
        setHoldNavigation(true);
        const result = await dispatch(
          enableTwoFactor({ challengeToken, code })
        ).unwrap();
        setRecoveryCodes(result.recoveryCodes || []);
        setPhase('recoveryCodes');
        return;
      }

      const action =
        phase === 'recovery'
          ? recoveryTwoFactor({ challengeToken, code })
          : verifyTwoFactor({ challengeToken, code });
      await dispatch(action).unwrap();
    } catch {
      // ошибка уже в state.error
    }
  };

  const renderRecoveryCodes = () => (
    <div>
      <h2 style={{ textAlign: 'center' }}>Сохраните коды</h2>
      <p style={{ color: '#64748b', fontSize: 12.5, lineHeight: 1.5 }}>
        Это 10 одноразовых кодов восстановления. Они показываются один раз.
        Сохраните их в надёжном месте: если потеряете телефон, вход будет по
        одному из них.
      </p>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: 6,
          margin: '12px 0 16px',
          padding: 12,
          border: '1px solid #dbe4ef',
          borderRadius: 10,
          background: '#f8fafc',
          fontFamily: 'monospace',
          fontSize: 13,
        }}
      >
        {recoveryCodes.map((item) => (
          <span key={item}>{item}</span>
        ))}
      </div>
      <Button
        type="button"
        variant="primary"
        onClick={() => {
          setHoldNavigation(false);
          navigate(isPlatformAdmin ? '/platform' : '/app', { replace: true });
        }}
      >
        Я сохранил коды — продолжить
      </Button>
    </div>
  );

  const renderCodeStep = () => (
    <form onSubmit={handleCode}>
      <h2>{phase === 'setup' ? 'Настройте 2FA' : 'Введите код'}</h2>
      {phase === 'setup' && setupData && (
        <>
          <p style={{ color: '#64748b', fontSize: 12.5, lineHeight: 1.5 }}>
            Откройте <strong>Яндекс Ключ</strong> (или Google Authenticator),
            добавьте аккаунт по QR-коду и введите 6 цифр.
          </p>
          <img
            src={setupData.qrDataUrl}
            alt="QR для Яндекс Ключа"
            style={{ display: 'block', width: 220, maxWidth: '100%', margin: '0 auto 10px' }}
          />
          <div
            style={{
              marginBottom: 12,
              padding: '8px 10px',
              borderRadius: 8,
              background: '#f8fafc',
              color: '#334155',
              fontFamily: 'monospace',
              fontSize: 11,
              wordBreak: 'break-all',
            }}
          >
            {setupData.secret}
          </div>
        </>
      )}
      {phase === 'code' && (
        <p style={{ color: '#64748b', fontSize: 12.5, lineHeight: 1.5 }}>
          Введите 6-значный код из Яндекс Ключа. Если телефон недоступен —
          используйте код восстановления.
        </p>
      )}
      {phase === 'recovery' && (
        <p style={{ color: '#64748b', fontSize: 12.5, lineHeight: 1.5 }}>
          Введите один из 10 кодов восстановления.
        </p>
      )}

      <input
        autoFocus
        type="text"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        inputMode={phase === 'recovery' ? 'text' : 'numeric'}
        maxLength={phase === 'recovery' ? 20 : 6}
        placeholder={phase === 'recovery' ? 'XXXXX-XXXXX' : '000000'}
        style={{
          width: '100%',
          boxSizing: 'border-box',
          padding: '12px 14px',
          border: '1px solid #cbd5e1',
          borderRadius: 10,
          fontSize: 22,
          letterSpacing: '0.25em',
          textAlign: 'center',
          fontFamily: 'monospace',
          marginBottom: 12,
        }}
        disabled={loginLoading}
      />
      {error && <div className={styles.error}>{error}</div>}
      <Button type="submit" variant="primary" disabled={loginLoading}>
        {loginLoading
          ? 'Проверяем...'
          : phase === 'setup'
          ? 'Включить 2FA'
          : 'Подтвердить'}
      </Button>

      {phase === 'code' && (
        <p style={{ marginTop: 12, textAlign: 'center' }}>
          <button
            type="button"
            onClick={() => {
              setCode('');
              setPhase('recovery');
            }}
            style={{ border: 0, background: 'none', color: '#4A90E2', cursor: 'pointer', fontSize: 12.5 }}
          >
            Использовать код восстановления
          </button>
        </p>
      )}
      {phase === 'recovery' && (
        <p style={{ marginTop: 12, textAlign: 'center' }}>
          <button
            type="button"
            onClick={() => {
              setCode('');
              setPhase('code');
            }}
            style={{ border: 0, background: 'none', color: '#4A90E2', cursor: 'pointer', fontSize: 12.5 }}
          >
            Вернуться к коду из приложения
          </button>
        </p>
      )}
    </form>
  );

  return (
    <div className={styles.authPage}>
      <Card className={styles.authCard}>
        <img
          src={brandLogo}
          alt="Juurnal"
          style={{
            width: 180,
            maxWidth: '100%',
            display: 'block',
            margin: '0 auto 18px',
          }}
        />
        {phase === 'recoveryCodes' ? (
          renderRecoveryCodes()
        ) : phase === 'credentials' ? (
          <>
            <h2>Вход</h2>
            {tenantSlug && (
              <p className={styles.hint}>
                Школа: <strong>{tenantSlug}</strong>
              </p>
            )}
            <form onSubmit={handleSubmit}>
              <Input
                label="Введите логин или email"
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                required
              />
              <div style={{ position: 'relative' }}>
                <Input
                  label="Пароль"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  style={{ paddingRight: 44 }}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                  title={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                  style={{
                    position: 'absolute',
                    right: 10,
                    top: 34,
                    border: 'none',
                    background: 'transparent',
                    cursor: 'pointer',
                    fontSize: 18,
                    lineHeight: 1,
                    color: '#64748b',
                    padding: 4,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {showPassword ? <EyeIcon off /> : <EyeIcon />}
                </button>
              </div>
              {error && <div className={styles.error}>{error}</div>}
              <Button type="submit" variant="primary" disabled={loginLoading}>
                {loginLoading ? 'Загрузка...' : 'Войти'}
              </Button>
            </form>
            <p className={styles.link}>
              Забыли пароль? Обратитесь к администратору вашего центра.
            </p>
            <p
              style={{
                margin: '14px 0 0',
                color: '#64748b',
                fontSize: 11.5,
                lineHeight: 1.45,
                textAlign: 'center',
              }}
            >
              Входя в систему, вы подтверждаете, что ваш Детский центр оформил
              все необходимые согласия. Подробнее:{' '}
              <a
                href="/privacy-policy"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: '#2f6fb0' }}
              >
                Политика конфиденциальности
              </a>
            </p>
          </>
        ) : (
          renderCodeStep()
        )}
      </Card>
    </div>
  );
};

export default LoginPage;
