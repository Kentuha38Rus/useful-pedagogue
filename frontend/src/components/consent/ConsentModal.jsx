import React, { useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import api from '../../utils/api';
import { markConsented, updateSettings } from '../../store/slices/authSlice';
import { subscribePush, unsubscribePush, deletePushSubscriptionOnServer } from '../../utils/notifications';
import Button from '../common/Button';
import styles from './ConsentModal.module.scss';

const ConsentModal = () => {
  const dispatch = useDispatch();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const finish = () => {
    dispatch(markConsented());
  };

  const submit = async (agreedToPush) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setWarning('');

    try {
      // Сначала фиксируем выбор. Одинаковый выбор backend не дублирует.
      await api.post('/auth/consent', { agreedToPush });
      dispatch(updateSettings({ pushEnabled: agreedToPush }));

      if (agreedToPush) {
        let result = null;
        try {
          result = await subscribePush();
        } catch (_) {
          result = { ok: false };
        }

        if (!result?.ok) {
          // Согласие уже сохранено, но подписка не оформилась.
          // Не закрываем окно молча — объясняем, что делать.
          dispatch(updateSettings({ pushEnabled: false }));
          setBusy(false);
          setWarning(
            'Согласие сохранено, но push пока не подключён. ' +
              'На iPhone уведомления работают только в приложении, добавленном ' +
              'на экран «Домой» (iOS 16.4+). На Android разрешите уведомления ' +
              'для сайта. Позже push можно включить в «Настройках».'
          );
          return;
        }
      } else {
        // Если подписка осталась от прошлой версии приложения — снимаем её.
        try {
          const result = await unsubscribePush();
          await deletePushSubscriptionOnServer(result?.endpoint || null);
        } catch (_) {
          /* best effort */
        }
      }

      finish();
    } catch (err) {
      setError(
        err.response?.data?.message ||
          'Не удалось сохранить согласие. Попробуйте ещё раз.'
      );
      setBusy(false);
    }
  };

  if (warning) {
    return (
      <div className={styles.overlay} role="dialog" aria-modal="true" aria-labelledby="consent-warning-title">
        <div className={styles.card}>
          <div className={styles.badge}>Juurnal</div>
          <h2 id="consent-warning-title" className={styles.title}>
            Согласие сохранено
          </h2>
          <p className={styles.text}>{warning}</p>
          <p className={styles.fine}>
            Политика конфиденциальности:{' '}
            <a href="/privacy-policy" target="_blank" rel="noopener noreferrer">
              открыть
            </a>
          </p>
          <div className={styles.actions}>
            <Button type="button" variant="primary" onClick={finish}>
              Продолжить
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-labelledby="consent-title">
      <div className={styles.card}>
        <div className={styles.badge}>Juurnal</div>
        <h2 id="consent-title" className={styles.title}>
          Будьте всегда на связи!
        </h2>
        <p className={styles.text}>
          Ваш центр уже оформил основные документы. Но чтобы мы могли присылать
          вам Push-уведомления (напоминания о занятиях, изменения в расписании
          или новые сообщения) на телефон, нам нужно ваше отдельное разрешение
          на передачу данных через сервисы Google и Apple.
        </p>

        <label className={styles.checkbox}>
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            disabled={busy}
          />
          <span>
            Я согласен(на) получать Push-уведомления.
          </span>
        </label>

        <p className={styles.fine}>
          Фиксируем дату и IP для вашей защиты.{' '}
          <a href="/privacy-policy" target="_blank" rel="noopener noreferrer">
            Политика конфиденциальности
          </a>
        </p>

        {error && <div className={styles.error}>{error}</div>}

        <div className={styles.actions}>
          <Button
            type="button"
            variant="secondary"
            onClick={() => submit(false)}
            disabled={busy}
          >
            Не сейчас
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => submit(true)}
            disabled={!agreed || busy}
          >
            {busy ? 'Сохраняем...' : 'Подтвердить'}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default ConsentModal;
