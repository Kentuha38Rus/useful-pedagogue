import React, { useState, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { login, logout } from '../../store/slices/authSlice';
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      navigate(isPlatformAdmin ? '/platform' : '/app', { replace: true });
    }
  }, [isAuthenticated, isPlatformAdmin, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await dispatch(login({ identifier, password })).unwrap();
    } catch {
      // ошибка уже в state.error
    }
  };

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
          Входя в систему, вы подтверждаете, что ваш Детский центр оформил все
          необходимые согласия. Подробнее:{' '}
          <a
            href="/privacy-policy"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: '#2f6fb0' }}
          >
            Политика конфиденциальности
          </a>
        </p>
      </Card>
    </div>
  );
};

export default LoginPage;