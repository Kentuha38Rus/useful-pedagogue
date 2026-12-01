import React, { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { login } from '../../store/slices/authSlice';
import Button from '../../components/common/Button';
import Input from '../../components/common/Input';
import Card from '../../components/common/Card';
import EyeIcon from '../../components/common/EyeIcon';

const LoginPage = () => {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { loginLoading, error } = useSelector((state) => state.auth);

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await dispatch(login({ identifier, password })).unwrap();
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
    background: '#f0f2f5',
  };
  const cardStyle = {
    width: '100%',
    maxWidth: '400px',
    padding: '30px',
    boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
    background: 'white',
    borderRadius: '8px',
  };
  const errorStyle = {
    color: 'red',
    marginBottom: '10px',
  };

  return (
    <div style={containerStyle}>
      <Card style={cardStyle}>
        <h2>Вход в админ-панель</h2>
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
          <Button type="submit" variant="primary" disabled={loginLoading}>
            {loginLoading ? 'Загрузка...' : 'Войти'}
          </Button>
        </form>
      </Card>
    </div>
  );
};

export default LoginPage;