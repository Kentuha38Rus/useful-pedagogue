import React, { useEffect, useState } from 'react';
import api from '../../utils/api';
import Button from '../common/Button';

const TwoFactorSettings = () => {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState(null); // 'disable' | 'regenerate'
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState([]);

  const loadStatus = async () => {
    try {
      const { data } = await api.get('/auth/2fa/status');
      setStatus(data);
    } catch (err) {
      setError(err.response?.data?.message || 'Не удалось загрузить статус 2FA');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const resetForm = () => {
    setAction(null);
    setPassword('');
    setCode('');
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!action || busy) return;
    setBusy(true);
    setError('');

    try {
      const url =
        action === 'disable'
          ? '/auth/2fa/disable'
          : '/auth/2fa/recovery-codes';
      const { data } = await api.post(url, { password, code });
      if (action === 'regenerate') {
        setRecoveryCodes(data.recoveryCodes || []);
        await loadStatus();
      } else {
        setRecoveryCodes([]);
        await loadStatus();
      }
      setAction(null);
      setPassword('');
      setCode('');
    } catch (err) {
      setError(err.response?.data?.message || 'Не удалось выполнить действие');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div style={{ marginTop: 24, color: '#64748b', fontSize: 13 }}>
        Проверяем 2FA...
      </div>
    );
  }

  return (
    <div
      style={{
        marginTop: 24,
        padding: 18,
        border: '1px solid #dbe4ef',
        borderRadius: 14,
        background: '#fff',
        maxWidth: 720,
      }}
    >
      <h2 style={{ marginTop: 0, fontSize: 18 }}>Двухфакторная аутентификация</h2>
      <p style={{ margin: '0 0 12px', color: '#475569', fontSize: 13, lineHeight: 1.5 }}>
        {status?.enabled
          ? `Включена. Кодов восстановления осталось: ${status.recoveryCodesLeft ?? 0}.`
          : 'Не включена. При следующем входе в админ-панель система попросит настроить Яндекс Ключ.'}
      </p>

      {status?.enabled && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Button
            type="button"
            variant="default"
            onClick={() => {
              setError('');
              setRecoveryCodes([]);
              setAction('regenerate');
            }}
          >
            Перевыпустить коды восстановления
          </Button>
          <Button
            type="button"
            variant="danger"
            onClick={() => {
              setError('');
              setRecoveryCodes([]);
              setAction('disable');
            }}
          >
            Отключить 2FA
          </Button>
        </div>
      )}

      {action && (
        <form
          onSubmit={handleSubmit}
          style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid #e2e8f0' }}
        >
          <div style={{ color: '#334155', fontSize: 13, marginBottom: 8 }}>
            {action === 'disable'
              ? 'Для отключения введите пароль и текущий код из приложения.'
              : 'Для перевыпуска введите пароль и текущий код из приложения.'}
          </div>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Пароль"
            autoComplete="current-password"
            required
            style={{
              width: '100%',
              boxSizing: 'border-box',
              padding: '9px 11px',
              border: '1px solid #cbd5e1',
              borderRadius: 8,
              marginBottom: 8,
            }}
          />
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="6-значный код"
            inputMode="numeric"
            maxLength={6}
            required
            style={{
              width: '100%',
              boxSizing: 'border-box',
              padding: '9px 11px',
              border: '1px solid #cbd5e1',
              borderRadius: 8,
              marginBottom: 10,
              fontFamily: 'monospace',
              letterSpacing: '0.15em',
            }}
          />
          {error && (
            <div style={{ color: '#b91c1c', fontSize: 12.5, marginBottom: 8 }}>
              {error}
            </div>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? 'Проверяем...' : 'Подтвердить'}
            </Button>
            <Button type="button" variant="default" onClick={resetForm} disabled={busy}>
              Отмена
            </Button>
          </div>
        </form>
      )}

      {recoveryCodes.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <div style={{ color: '#7c2d12', fontSize: 12.5, marginBottom: 8 }}>
            Новые коды показываются один раз. Сохраните их.
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: 6,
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
        </div>
      )}

      {error && !action && (
        <div style={{ marginTop: 10, color: '#b91c1c', fontSize: 12.5 }}>
          {error}
        </div>
      )}
    </div>
  );
};

export default TwoFactorSettings;
