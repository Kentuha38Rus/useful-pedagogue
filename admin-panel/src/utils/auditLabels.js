export const ROLE_LABELS = {
  admin: 'Администратор',
  teacher: 'Преподаватель',
  parent: 'Родитель',
  platform_admin: 'Платформа',
};

export const ENTITY_LABELS = {
  users: 'Пользователи',
  children: 'Дети',
  groups: 'Группы',
  courses: 'Курсы',
  lessons: 'Занятия',
  attendance: 'Посещаемость',
  branches: 'Филиалы',
  finance: 'Финансы',
  salary: 'Зарплата',
  inventory: 'Склад',
  chats: 'Чаты',
  messages: 'Сообщения',
  notifications: 'Уведомления',
  consents: 'Согласия',
  settings: 'Настройки',
  tenants: 'Центры',
  platform: 'Платформа',
  auth: 'Вход и доступ',
  'audit-logs': 'Журнал действий',
  reports: 'Отчёты',
  schedule: 'Расписание',
  support: 'Поддержка',
  system: 'Система',
};

const RESOURCE_LABELS = {
  role: 'роль',
  password: 'пароль',
  status: 'статус',
  view: 'просмотр',
  list: 'список',
  export: 'выгрузка',
  create: 'создание',
  update: 'изменение',
  delete: 'удаление',
  charges: 'начисления',
  payments: 'платежи',
  transactions: 'операции',
  categories: 'категории',
  balances: 'остатки',
  issues: 'заявки',
  items: 'позиции',
  units: 'единицы',
  movements: 'движения',
  broadcast: 'рассылка',
  subscribe: 'подписка',
  unsubscribe: 'отписка',
  attendance: 'посещаемость',
  lessons: 'занятия',
  children: 'дети',
  groups: 'группы',
  users: 'пользователи',
  consents: 'согласия',
  settings: 'настройки',
  tenants: 'центры',
  messages: 'сообщения',
  notifications: 'уведомления',
  reports: 'отчёты',
  schedule: 'расписание',
  support: 'поддержка',
};

const VERB_LABELS = {
  create: 'создание',
  update: 'изменение',
  delete: 'удаление',
  view: 'просмотр',
  list: 'список',
  export: 'выгрузка',
  login: 'вход',
  logout: 'выход',
  subscribe: 'подписка',
  unsubscribe: 'отписка',
  broadcast: 'рассылка',
};

const ACTION_LABELS = {
  'auth.login': 'Вход',
  'auth.login_password': 'Вход: пароль подтверждён',
  'auth.login_failed': 'Неудачный вход',
  'auth.login_blocked': 'Вход заблокирован',
  'auth.register': 'Регистрация',
  'auth.register_failed': 'Неудачная регистрация',
  'auth.consent': 'Согласие на обработку данных',
  'auth.2fa_setup': 'Настройка 2FA',
  'auth.2fa_enabled': '2FA включена',
  'auth.2fa_enable_failed': 'Ошибка включения 2FA',
  'auth.2fa_verified': '2FA подтверждена',
  'auth.2fa_verify_failed': 'Неверный код 2FA',
  'auth.2fa_recovery_used': 'Вход по коду восстановления',
  'auth.2fa_recovery_failed': 'Неверный код восстановления',
  'auth.2fa_disabled': '2FA отключена',
  'auth.2fa_disable_failed': 'Ошибка отключения 2FA',
  'auth.2fa_recovery_codes_regenerated': 'Коды восстановления перевыпущены',
  'auth.2fa_recovery_codes_failed': 'Ошибка перевыпуска кодов',
  'users.role': 'Пользователи: изменение роли',
  'users.password': 'Пользователи: смена пароля',
  'users.view': 'Пользователи: просмотр',
  'children.view': 'Дети: просмотр карточки',
  'groups.view': 'Группы: просмотр',
  'lessons.view': 'Занятия: просмотр',
  'attendance.view': 'Посещаемость: просмотр',
  'finance.charges': 'Финансы: начисления',
  'finance.payments': 'Финансы: платежи',
  'finance.transactions': 'Финансы: операции',
  'salary.view': 'Зарплата: просмотр',
  'inventory.view': 'Склад: просмотр',
  'chats.broadcast': 'Чаты: рассылка',
  'notifications.subscribe': 'Уведомления: подписка',
  'notifications.unsubscribe': 'Уведомления: отписка',
  'consents.view': 'Согласия: просмотр',
  'settings.update': 'Настройки: изменение',
  'tenants.update': 'Центры: изменение',
  'tenants.view': 'Центры: просмотр',
  'audit-logs.view': 'Журнал действий: просмотр',
};

export const roleLabel = (role) => ROLE_LABELS[role] || role || '—';

export const resultLabel = (result) => {
  if (result === 'success') return 'Успешно';
  if (result === 'failure') return 'Ошибка';
  return '—';
};

export const entityLabel = (entity) => ENTITY_LABELS[entity] || entity || '—';

export const actionLabel = (rowOrAction) => {
  const action = typeof rowOrAction === 'string'
    ? rowOrAction
    : rowOrAction?.action;
  if (!action) return '—';
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];

  const parts = String(action).split('.');
  const entity = ENTITY_LABELS[parts[0]] || parts[0];
  const rest = parts.slice(1).map(
    (part) => RESOURCE_LABELS[part] || VERB_LABELS[part] || part
  );
  return rest.length ? `${entity}: ${rest.join(' ')}` : entity;
};
