import React, { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { login } from '../../store/slices/authSlice';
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
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { loginLoading, error } = useSelector((state) => state.auth);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!accepted) return;
    try {
      const user = await dispatch(login({ identifier, password })).unwrap();
      if (user && !user.hasConsented) {
        try {
          await api.post('/auth/consent', { agreedToPush: false });
        } catch (err) {
          console.warn('Admin consent record failed:', err.message);
        }
      }
      // Редирект сразу после успешного входа
      navigate('/', { replace: true });
    } catch (err) {
      console.error('Login error:', err);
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
    maxWidth: '400px',
    padding: '30px',
    boxShadow: '0 18px 50px rgba(44, 62, 80, 0.12)',
    background: 'white',
    border: '1px solid #dbe4ef',
    borderRadius: '22px',
  };
  const errorStyle = {
    color: 'red',
    marginBottom: '10px',
  };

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
        <h2 style={{ textAlign: 'center', marginBottom: 20 }}>
          Вход в админ-панель
        </h2>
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
      </Card>
    </div>
  );
};

export default LoginPage;