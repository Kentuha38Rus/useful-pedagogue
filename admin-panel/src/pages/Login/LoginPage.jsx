import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import {
  login,
  logout,
  setupTwoFactor,
  enableTwoFactor,
  verifyTwoFactor,
  recoveryTwoFactor,
} from '../../store/slices/authSlice';
import api from '../../utils/api';
import Button from '../../components/common/Button';
import Input from '../../components/common/Input';
import Card from '../../components/common/Card';
import EyeIcon from '../../components/common/EyeIcon';
import brandLogo from '../../assets/images/brand-logo.webp';

const appBase = String(import.meta.env.VITE_APP_URL || 'https://app.juurnal.ru').replace(/\/$/, '');
const privacyUrl = `${appBase}/privacy-policy`;

const LoginPage = () => {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [accepted, setAccepted] = useState(false);

  const [phase, setPhase] = useState('credentials');
  const [challengeToken, setChallengeToken] = useState('');
  const [setupData, setSetupData] = useState(null);
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [holdNavigation, setHoldNavigation] = useState(false);

  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { loginLoading, error, isAuthenticated } = useSelector(
    (state) => state.auth
  );

  useEffect(() => {
    dispatch(logout());
  }, [dispatch]);

  useEffect(() => {
    if (isAuthenticated && !holdNavigation && phase !== 'recoveryCodes') {
      navigate('/', { replace: true });
    }
  }, [isAuthenticated, holdNavigation, phase, navigate]);

  const recordAdminConsent = async (user) => {
    if (!user || user.hasConsented) return;
    try {
      await api.post('/auth/consent', { agreedToPush: false });
    } catch (err) {
      console.warn('Admin consent record failed:', err.message);
    }
  };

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

  const handleCredentials = async (e) => {
    e.preventDefault();
    if (!accepted) return;
    try {
      const result = await dispatch(login({ identifier, password })).unwrap();
      if (result?.requires2FA) {
        await beginTwoFactor(result);
        return;
      }
      navigate('/', { replace: true });
    } catch (err) {
      // ошибка уже в state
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
        await recordAdminConsent(result.user);
        setRecoveryCodes(result.recoveryCodes || []);
        setPhase('recoveryCodes');
        return;
      }

      const action =
        phase === 'recovery'
          ? recoveryTwoFactor({ challengeToken, code })
          : verifyTwoFactor({ challengeToken, code });
      const result = await dispatch(action).unwrap();
      await recordAdminConsent(result.user);
      navigate('/', { replace: true });
    } catch (err) {
      // ошибка уже в state
    }
  };

  const containerStyle = {
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: '100vh',
    padding: '16px',
    background:
      'radial-gradient(circle at 15% 0%, #e6f1fb 0, rgba(230, 241, 251, 0) 45%), #f4f7fb',
  };
  const cardStyle = {
    width: '100%',
    maxWidth: '430px',
    padding: '30px',
    boxShadow: '0 18px 50px rgba(44, 62, 80, 0.12)',
    background: 'white',
    border: '1px solid #dbe4ef',
    borderRadius: '22px',
  };
  const errorStyle = {
    color: '#b91c1c',
    marginBottom: '10px',
    fontSize: 13,
  };
  const codeInputStyle = {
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
  };
  const helpStyle = {
    margin: '0 0 12px',
    color: '#64748b',
    fontSize: 12.5,
    lineHeight: 1.5,
  };

  const renderCodeStep = () => (
    <form onSubmit={handleCode}>
      <h2 style={{ textAlign: 'center', marginBottom: 8 }}>
        {phase === 'setup' ? 'Настройте 2FA' : 'Введите код'}
      </h2>
      {phase === 'setup' && setupData && (
        <>
          <p style={helpStyle}>
            Откройте <strong>Яндекс Ключ</strong> (или Google Authenticator),
            добавьте аккаунт по QR-коду и введите 6 цифр. Если QR не
            сканируется — введите ключ вручную.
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
        <p style={helpStyle}>
          Введите 6-значный код из Яндекс Ключа. Если телефон недоступен —
          используйте код восстановления.
        </p>
      )}
      {phase === 'recovery' && (
        <p style={helpStyle}>
          Введите один из 10 кодов восстановления. Каждый код работает один раз.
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
        style={codeInputStyle}
        disabled={loginLoading}
      />
      {error && <div style={errorStyle}>{error}</div>}
      <Button type="submit" variant="primary" disabled={loginLoading}>
        {loginLoading
          ? 'Проверяем...'
          : phase === 'setup'
          ? 'Включить 2FA'
          : 'Подтвердить'}
      </Button>

      {phase === 'code' && (
        <p style={{ ...helpStyle, marginTop: 12, textAlign: 'center' }}>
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
        <p style={{ ...helpStyle, marginTop: 12, textAlign: 'center' }}>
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

  const renderRecoveryCodes = () => (
    <div>
      <h2 style={{ textAlign: 'center', marginBottom: 8 }}>Сохраните коды</h2>
      <p style={helpStyle}>
        Это <strong>10 одноразовых кодов восстановления</strong>. Они показываются
        один раз. Распечатайте или сохраните в надёжном месте. Если потеряете
        телефон — войдёте по одному из них.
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
          navigate('/', { replace: true });
        }}
      >
        Я сохранил коды — продолжить
      </Button>
    </div>
  );

  return (
    <div style={containerStyle}>
      <Card style={cardStyle}>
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
            <h2 style={{ textAlign: 'center', marginBottom: 20 }}>
              Вход в админ-панель
            </h2>
            <form onSubmit={handleCredentials}>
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
                    top: '50%',
                    transform: 'translateY(-50%)',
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
              {error && <div style={errorStyle}>{error}</div>}
              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 8,
                  margin: '4px 0 14px',
                  color: '#475569',
                  fontSize: 12.5,
                  lineHeight: 1.45,
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={accepted}
                  onChange={(e) => setAccepted(e.target.checked)}
                  style={{ marginTop: 2, accentColor: '#4A90E2' }}
                />
                <span>
                  Я принимаю условия{' '}
                  <a
                    href={privacyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: '#4A90E2' }}
                  >
                    Политики конфиденциальности
                  </a>
                </span>
              </label>
              <Button
                type="submit"
                variant="primary"
                disabled={loginLoading || !accepted}
              >
                {loginLoading ? 'Загрузка...' : 'Войти'}
              </Button>
            </form>
          </>
        ) : (
          renderCodeStep()
        )}
      </Card>
    </div>
  );
};

export default LoginPage;
