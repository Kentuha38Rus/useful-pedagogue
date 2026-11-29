import api from './api';

const MODE_KEY = 'adminTrainingMode';
const REAL_TOKEN_KEY = 'trainingRealToken';
const REAL_USER_KEY = 'trainingRealUserId';
const DONE_PREFIX = 'trainingDone:';

export const isTrainingMode = () => {
  try {
    return localStorage.getItem(MODE_KEY) === '1';
  } catch (_) {
    return false;
  }
};

export const isTrainingDone = (userId) => {
  if (!userId) return false;
  try {
    return localStorage.getItem(`${DONE_PREFIX}${userId}`) === '1';
  } catch (_) {
    return false;
  }
};

export const markTrainingDone = (userId) => {
  if (!userId) return;
  try {
    localStorage.setItem(`${DONE_PREFIX}${userId}`, '1');
  } catch (_) {
    /* noop */
  }
};

/**
 * Создаёт/открывает тестовый центр и переключает браузер на его токен.
 * Токен реального центра сохраняется, чтобы вернуться после обучения.
 */
export const startTrainingSession = async () => {
  const realToken = localStorage.getItem('token');
  if (!realToken) throw new Error('Нет активной сессии');

  const { data } = await api.post('/training/start');

  localStorage.setItem(REAL_TOKEN_KEY, realToken);
  localStorage.setItem(REAL_USER_KEY, data.realUserId || '');
  localStorage.setItem('token', data.token);
  localStorage.setItem(MODE_KEY, '1');
  // В тестовом центре обучение должно начаться заново
  localStorage.removeItem('adminTourSeenTraining');

  return data;
};

/** Завершает обучение: удаляет тестовый центр и возвращает реальный токен. */
export const finishTrainingSession = async () => {
  await api.post('/training/finish');

  const realToken = localStorage.getItem(REAL_TOKEN_KEY);
  const realUserId = localStorage.getItem(REAL_USER_KEY);

  if (realToken) localStorage.setItem('token', realToken);
  localStorage.removeItem(MODE_KEY);
  localStorage.removeItem(REAL_TOKEN_KEY);
  localStorage.removeItem(REAL_USER_KEY);
  localStorage.removeItem('adminTourSeenTraining');

  if (realUserId) markTrainingDone(realUserId);

  window.location.replace('/');
};

/** Аварийный выход из обучения (например, истёк токен тестового центра). */
export const exitTrainingSilently = () => {
  try {
    const realToken = localStorage.getItem(REAL_TOKEN_KEY);
    if (realToken) localStorage.setItem('token', realToken);
    localStorage.removeItem(MODE_KEY);
    localStorage.removeItem(REAL_TOKEN_KEY);
    localStorage.removeItem(REAL_USER_KEY);
  } catch (_) {
    /* noop */
  }
};

/** Полная очистка следов обучения (используется при новом входе). */
export const clearTrainingState = () => {
  try {
    localStorage.removeItem(MODE_KEY);
    localStorage.removeItem(REAL_TOKEN_KEY);
    localStorage.removeItem(REAL_USER_KEY);
  } catch (_) {
    /* noop */
  }
};
