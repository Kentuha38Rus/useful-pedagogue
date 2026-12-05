/* eslint-disable no-console */
/**
 * Демо-центр для проверки админки и приложения.
 *
 * Создаёт отдельный тенант `demo-center` со своим администратором,
 * педагогами, родителями, детьми, филиалами, группами, занятиями,
 * оплатами, зарплатой, имуществом, чатами и уведомлениями.
 *
 * Реальные данные не затрагиваются: все записи привязаны к демо-тенанту.
 *
 * Запуск (в контейнере backend):
 *   node src/scripts/seed-demo-center.js --dry-run
 *   ALLOW_DANGEROUS_SCRIPTS=1 node src/scripts/seed-demo-center.js --yes
 *   ALLOW_DANGEROUS_SCRIPTS=1 node src/scripts/seed-demo-center.js --remove
 *
 * --reset  удалить существующий демо-центр и создать заново
 */

const bcrypt = require('bcryptjs');
const {
  sequelize,
  Tenant,
  Branch,
  User,
  Child,
  Course,
  Group,
  Lesson,
  Attendance,
  ChildGroup,
  Message,
  Notification,
  LessonResponse,
  InventoryCategory,
  InventoryItem,
  InventoryUnit,
  InventoryBalance,
  InventoryMovement,
  InventoryIssue,
  FinanceCategory,
  FinanceTransaction,
  FinanceCharge,
  FinancePayment,
} = require('../models');
const { getZonedNow } = require('../utils/timezone');

const TENANT_SLUG = 'demo-center';
const TENANT_NAME = 'Демо-центр';
const TZ = 'Asia/Irkutsk';

const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run');
const YES = args.has('--yes');
const REMOVE = args.has('--remove');
const RESET = args.has('--reset');

const today = getZonedNow(TZ).date;

// ---------------------------------------------------------------------------
// Даты
// ---------------------------------------------------------------------------
const DAY_NAMES = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

const addDays = (dateStr, days) => {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const dayKey = (dateStr) =>
  DAY_NAMES[new Date(`${dateStr}T00:00:00Z`).getUTCDay()];

const monthOf = (dateStr) => dateStr.slice(0, 7);

const lastDayOfMonth = (period) => {
  const [year, month] = period.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
};

const monthFactor = (startDate, period) => {
  const [year, month] = period.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const startDay =
    startDate.slice(0, 7) === period ? Number(startDate.slice(8, 10)) : 1;
  return (daysInMonth - startDay + 1) / daysInMonth;
};

const shortDate = (dateStr) =>
  `${dateStr.slice(8, 10)}.${dateStr.slice(5, 7)}`;

const atNoon = (dateStr) => new Date(`${dateStr}T10:00:00Z`);

const round10 = (value) => Math.round(value / 10) * 10;

// ---------------------------------------------------------------------------
// Данные
// ---------------------------------------------------------------------------
const USERS = [
  {
    key: 'admin',
    username: 'admin.demo',
    email: 'admin.demo@example.com',
    password: 'DemoAdmin2026!',
    name: 'Соколова Ирина Сергеевна',
    phone: '+7 (914) 555-10-01',
    role: 'admin',
  },
  {
    key: 'anna',
    username: 'anna.demo',
    email: 'anna.demo@example.com',
    password: 'DemoTeacher2026!',
    name: 'Морозова Анна Викторовна',
    phone: '+7 (914) 555-20-01',
    role: 'teacher',
  },
  {
    key: 'dmitry',
    username: 'dmitry.demo',
    email: 'dmitry.demo@example.com',
    password: 'DemoTeacher2026!',
    name: 'Лебедев Дмитрий Александрович',
    phone: '+7 (914) 555-20-02',
    role: 'teacher',
  },
  {
    key: 'parent1',
    username: 'ekaterina.demo',
    email: 'ekaterina.demo@example.com',
    password: 'DemoParent2026!',
    name: 'Иванова Екатерина Андреевна',
    phone: '+7 (914) 555-30-01',
    role: 'parent',
  },
  {
    key: 'parent2',
    username: 'sergey.demo',
    email: 'sergey.demo@example.com',
    password: 'DemoParent2026!',
    name: 'Кузнецов Сергей Петрович',
    phone: '+7 (914) 555-30-02',
    role: 'parent',
  },
];

const CHILDREN = [
  {
    key: 'misha',
    parent: 'parent1',
    name: 'Миша',
    surname: 'Иванов',
    birthDate: '2018-04-12',
    diagnosis: 'Здоров',
    allergies: 'Нет',
    photoConsent: true,
    photoAngles: { front: true, left: true, right: true },
    extraInfo: 'Забирает бабушка по вторникам',
  },
  {
    key: 'sonya',
    parent: 'parent1',
    name: 'Соня',
    surname: 'Иванова',
    birthDate: '2020-09-03',
    diagnosis: 'Частые простуды, наблюдается у педиатра',
    allergies: 'Лёгкая непереносимость цитрусовых',
    photoConsent: true,
    photoAngles: { front: true },
    extraInfo: 'Нужен перерыв между занятиями 15 минут',
  },
  {
    key: 'artem',
    parent: 'parent2',
    name: 'Артём',
    surname: 'Кузнецов',
    birthDate: '2019-01-25',
    diagnosis: 'Здоров',
    allergies: 'Нет',
    photoConsent: false,
    photoAngles: null,
    extraInfo: 'Стесняется новых людей, нужна адаптация',
  },
  {
    key: 'polina',
    parent: 'parent2',
    name: 'Полина',
    surname: 'Кузнецова',
    birthDate: '2021-06-18',
    diagnosis: 'Здоров',
    allergies: 'Нет',
    photoConsent: true,
    photoAngles: { front: true, right: true },
    extraInfo: 'Ходит с младшей сестрой',
  },
];

const BRANCHES = [
  {
    key: 'central',
    name: 'Центральный',
    address: 'г. Иркутск, ул. Ленина, 15',
    phone: '+7 (3952) 55-10-10',
    startOffset: -30,
  },
  {
    key: 'north',
    name: 'Северный',
    address: 'г. Иркутск, ул. Победы, 8',
    phone: '+7 (3952) 55-20-20',
    startOffset: -7,
  },
];

const COURSES = [
  {
    key: 'robotics',
    name: 'Робототехника',
    price: 4500,
    description: 'Конструирование и программирование роботов для детей 7–9 лет',
  },
  {
    key: 'chess',
    name: 'Шахматы',
    price: 3500,
    description: 'Развитие логики и внимания через шахматные задачи',
  },
  {
    key: 'english',
    name: 'Английский язык',
    price: 4000,
    description: 'Разговорный английский в игровой форме',
  },
  {
    key: 'school',
    name: 'Подготовка к школе',
    price: 3800,
    description: 'Чтение, письмо и счёт для будущих первоклассников',
  },
  {
    key: 'art',
    name: 'Творческая мастерская',
    price: 3200,
    description: 'Рисование, лепка и поделки из природных материалов',
  },
];

const GROUPS = [
  {
    key: 'robotics-79',
    branch: 'central',
    course: 'robotics',
    teacher: 'anna',
    name: 'Робототехника 7–9',
    maxStudents: 8,
    schedule: { tuesday: ['17:00-18:00'], thursday: ['17:00-18:00'] },
  },
  {
    key: 'chess-68',
    branch: 'central',
    course: 'chess',
    teacher: 'dmitry',
    name: 'Шахматы 6–8',
    maxStudents: 8,
    schedule: { monday: ['16:00-17:00'], wednesday: ['16:00-17:00'] },
  },
  {
    key: 'english-68',
    branch: 'central',
    course: 'english',
    teacher: 'anna',
    name: 'Английский 6–8',
    maxStudents: 8,
    schedule: { saturday: ['10:00-11:00'] },
  },
  {
    key: 'school-prep',
    branch: 'north',
    course: 'school',
    teacher: 'dmitry',
    name: 'Подготовка к школе',
    maxStudents: 8,
    schedule: { tuesday: ['10:00-11:00'], thursday: ['10:00-11:00'] },
  },
  {
    key: 'art',
    branch: 'north',
    course: 'art',
    teacher: 'anna',
    name: 'Творческая мастерская',
    maxStudents: 8,
    schedule: { wednesday: ['17:30-18:30'] },
  },
  {
    key: 'sunday-chess',
    branch: 'central',
    course: 'chess',
    teacher: 'dmitry',
    name: 'Шахматы (воскресенье)',
    maxStudents: 8,
    schedule: { sunday: ['12:00-13:00'] },
  },
];

const LINKS = [
  ['misha', 'robotics-79'],
  ['artem', 'robotics-79'],
  ['sonya', 'chess-68'],
  ['artem', 'chess-68'],
  ['misha', 'english-68'],
  ['sonya', 'english-68'],
  ['sonya', 'school-prep'],
  ['polina', 'school-prep'],
  ['artem', 'art'],
  ['polina', 'art'],
  ['misha', 'sunday-chess'],
  ['polina', 'sunday-chess'],
];

const TOPICS = {
  robotics: [
    'Знакомство с конструктором',
    'Сборка первого робота',
    'Датчики и моторы',
    'Программирование движения',
    'Гонки роботов',
    'Робот-манипулятор',
    'Датчик расстояния',
    'Итоговый проект',
  ],
  chess: [
    'Шахматная доска и фигуры',
    'Как ходит пешка',
    'Ладья и слон',
    'Конь и ферзь',
    'Король и шах',
    'Мат в один ход',
    'Дебюты для начинающих',
    'Турнир внутри группы',
  ],
  english: [
    'Знакомство и приветствия',
    'Цвета и числа',
    'Животные',
    'Моя семья',
    'Еда и напитки',
    'Игрушки и игры',
    'Погода',
    'Мини-спектакль',
  ],
  school: [
    'Буквы и звуки',
    'Чтение слогов',
    'Счёт до 10',
    'Геометрические фигуры',
    'Письмо элементов букв',
    'Времена года',
    'Подготовка руки к письму',
    'Итоговое занятие',
  ],
  art: [
    'Осенний пейзаж',
    'Пластилиновые звери',
    'Аппликация из листьев',
    'Рисуем семью',
    'Поделка к празднику',
    'Нетрадиционные техники',
  ],
};

const CATEGORIES = [
  { key: 'tuition', type: 'income', name: 'Оплата занятий', sortOrder: 1 },
  { key: 'masterclass', type: 'income', name: 'Мастер-классы', sortOrder: 2 },
  { key: 'other-income', type: 'income', name: 'Прочие доходы', sortOrder: 3 },
  { key: 'rent', type: 'expense', name: 'Аренда', sortOrder: 1 },
  { key: 'utilities', type: 'expense', name: 'Коммунальные услуги', sortOrder: 2 },
  { key: 'internet', type: 'expense', name: 'Интернет и связь', sortOrder: 3 },
  { key: 'advertising', type: 'expense', name: 'Реклама', sortOrder: 4 },
  { key: 'cleaning', type: 'expense', name: 'Уборка и хозяйство', sortOrder: 5 },
  { key: 'inventory', type: 'expense', name: 'Закупка имущества', sortOrder: 6 },
  { key: 'salary', type: 'expense', name: 'Зарплата', sortOrder: 7 },
  { key: 'other-expense', type: 'expense', name: 'Прочие расходы', sortOrder: 8 },
];

const INVENTORY_CATEGORIES = [
  { key: 'equipment', name: 'Оборудование', sortOrder: 1 },
  { key: 'furniture', name: 'Мебель', sortOrder: 2 },
  { key: 'consumables', name: 'Расходники', sortOrder: 3 },
  { key: 'stationery', name: 'Канцелярия', sortOrder: 4 },
];

const INVENTORY_ITEMS = [
  {
    key: 'laptop',
    category: 'equipment',
    name: 'Ноутбук',
    kind: 'unit',
    unit: 'шт',
    price: 55000,
    minQuantity: 0,
  },
  {
    key: 'projector',
    category: 'equipment',
    name: 'Проектор',
    kind: 'unit',
    unit: 'шт',
    price: 42000,
    minQuantity: 0,
  },
  {
    key: 'robot',
    category: 'equipment',
    name: 'Робот-конструктор LEGO',
    kind: 'unit',
    unit: 'шт',
    price: 18000,
    minQuantity: 0,
  },
  {
    key: 'printer',
    category: 'equipment',
    name: 'Принтер',
    kind: 'unit',
    unit: 'шт',
    price: 25000,
    minQuantity: 0,
  },
  {
    key: 'table',
    category: 'furniture',
    name: 'Стол детский',
    kind: 'unit',
    unit: 'шт',
    price: 4500,
    minQuantity: 0,
  },
  {
    key: 'chair',
    category: 'furniture',
    name: 'Стул детский',
    kind: 'unit',
    unit: 'шт',
    price: 2200,
    minQuantity: 0,
  },
  {
    key: 'paper',
    category: 'consumables',
    name: 'Бумага А4',
    kind: 'bulk',
    unit: 'пачка',
    price: 350,
    minQuantity: 5,
  },
  {
    key: 'markers',
    category: 'stationery',
    name: 'Маркеры цветные',
    kind: 'bulk',
    unit: 'упак',
    price: 480,
    minQuantity: 3,
  },
  {
    key: 'wipes',
    category: 'consumables',
    name: 'Влажные салфетки',
    kind: 'bulk',
    unit: 'упак',
    price: 120,
    minQuantity: 4,
  },
  {
    key: 'glue',
    category: 'stationery',
    name: 'Клей-карандаш',
    kind: 'bulk',
    unit: 'шт',
    price: 90,
    minQuantity: 10,
  },
];

// ---------------------------------------------------------------------------
// Удаление
// ---------------------------------------------------------------------------
const WIPE_TABLES = [
  ['finance_payments', 'tenantId'],
  ['finance_charges', 'tenantId'],
  ['finance_transactions', 'tenantId'],
  ['finance_categories', 'tenantId'],
  ['inventory_issues', 'tenantId'],
  ['inventory_movements', 'tenantId'],
  ['inventory_balances', 'tenantId'],
  ['inventory_units', 'tenantId'],
  ['inventory_items', 'tenantId'],
  ['inventory_categories', 'tenantId'],
  ['lesson_responses', 'tenant_id'],
  ['notifications', 'tenant_id'],
  ['push_subscriptions', 'tenant_id'],
  ['messages', 'tenant_id'],
  ['Attendances', 'tenantId'],
  ['ChildGroups', 'tenantId'],
  ['Lessons', 'tenantId'],
  ['Groups', 'tenantId'],
  ['Children', 'tenantId'],
  ['Courses', 'tenantId'],
  ['branches', 'tenantId'],
  ['Users', 'tenantId'],
];

async function wipeTenantData(tid) {
  for (const [table, column] of WIPE_TABLES) {
    await sequelize.query(
      `DELETE FROM "${table}" WHERE "${column}" = :tid`,
      { replacements: { tid } }
    );
  }
}

// ---------------------------------------------------------------------------
// Вспомогательные функции
// ---------------------------------------------------------------------------
function attendanceStatus(childKey, lessonIndex) {
  const base = { misha: 0, sonya: 7, artem: 3, polina: 5 }[childKey] || 0;
  const value = (base + lessonIndex * 11) % 100;
  if (value < 82) return 'present';
  if (value < 92) return 'absent';
  return 'present';
}

function topicFor(courseKey, index) {
  const topics = TOPICS[courseKey] || ['Занятие'];
  return topics[index % topics.length];
}

function plannedCounts() {
  const lessons = GROUPS.reduce((sum, group) => {
    const branch = BRANCHES.find((b) => b.key === group.branch);
    const start = addDays(today, branch.startOffset);
    const end = addDays(today, 28);
    let count = 0;
    for (let d = start; d <= end; d = addDays(d, 1)) {
      const slots = group.schedule[dayKey(d)] || [];
      count += slots.length;
    }
    return sum + count;
  }, 0);

  const charges = LINKS.reduce((sum, [, groupKey]) => {
    const group = GROUPS.find((g) => g.key === groupKey);
    return sum + (group.branch === 'central' ? 2 : 1);
  }, 0);

  return {
    users: USERS.length,
    children: CHILDREN.length,
    branches: BRANCHES.length,
    courses: COURSES.length,
    groups: GROUPS.length,
    lessons,
    charges,
    inventoryUnits: 49,
  };
}

// ---------------------------------------------------------------------------
// Наполнение
// ---------------------------------------------------------------------------
async function seedDemoCenter() {
  const tenant = await Tenant.create({
    slug: TENANT_SLUG,
    name: TENANT_NAME,
    status: 'active',
    plan: 'pro',
    settings: { timezone: TZ, isDemo: true },
  });
  const tenantId = tenant.id;

  // --- Пользователи ---
  const userModels = {};
  for (const user of USERS) {
    userModels[user.key] = await User.create({
      tenantId,
      username: user.username,
      email: user.email,
      passwordHash: await bcrypt.hash(user.password, 10),
      name: user.name,
      phone: user.phone,
      role: user.role,
    });
  }

  // --- Дети ---
  const childModels = {};
  for (const child of CHILDREN) {
    childModels[child.key] = await Child.create({
      tenantId,
      parentId: userModels[child.parent].id,
      name: child.name,
      surname: child.surname,
      birthDate: child.birthDate,
      diagnosis: child.diagnosis,
      allergies: child.allergies,
      photoConsent: child.photoConsent,
      photoAngles: child.photoAngles,
      extraInfo: child.extraInfo,
    });
  }

  // --- Филиалы ---
  const branchModels = {};
  for (const branch of BRANCHES) {
    branchModels[branch.key] = await Branch.create({
      tenantId,
      name: branch.name,
      address: branch.address,
      phone: branch.phone,
      isActive: true,
    });
  }

  // --- Курсы ---
  const courseModels = {};
  for (const course of COURSES) {
    courseModels[course.key] = await Course.create({
      tenantId,
      name: course.name,
      description: course.description,
      price: course.price,
    });
  }

  // --- Группы ---
  const groupModels = {};
  for (const group of GROUPS) {
    groupModels[group.key] = await Group.create({
      tenantId,
      branchId: branchModels[group.branch].id,
      courseId: courseModels[group.course].id,
      teacherId: userModels[group.teacher].id,
      name: group.name,
      schedule: group.schedule,
      maxStudents: group.maxStudents,
    });
  }

  // --- Дети в группах ---
  for (const [childKey, groupKey] of LINKS) {
    await ChildGroup.create({
      tenantId,
      childId: childModels[childKey].id,
      groupId: groupModels[groupKey].id,
    });
  }

  // --- Занятия ---
  const groupLessons = {};
  for (const group of GROUPS) {
    groupLessons[group.key] = [];
    const branch = BRANCHES.find((b) => b.key === group.branch);
    const start = addDays(today, branch.startOffset);
    const end = addDays(today, 28);
    let index = 0;

    for (let date = start; date <= end; date = addDays(date, 1)) {
      const slots = group.schedule[dayKey(date)] || [];
      for (const slot of slots) {
        const [startTime, endTime] = slot.split('-');
        const [lesson] = await Lesson.findOrCreate({
          where: {
            groupId: groupModels[group.key].id,
            date,
            startTime: `${startTime}:00`,
          },
          defaults: {
            tenantId,
            endTime: `${endTime}:00`,
            topic: topicFor(group.course, index),
            is_cancelled: false,
          },
        });
        groupLessons[group.key].push({
          lesson,
          date,
          startTime: `${startTime}:00`,
          index,
        });
        index += 1;
      }
    }
  }

  // Одно отменённое занятие и одна замена преподавателя — для проверки статусов
  const roboticsPast = groupLessons['robotics-79'].filter(
    (item) => item.date < today
  );
  const cancelledLesson = roboticsPast[Math.floor(roboticsPast.length / 2)];
  if (cancelledLesson) {
    await cancelledLesson.lesson.update({ is_cancelled: true });
  }
  const substituteLesson = roboticsPast.find(
    (item) => item.date !== cancelledLesson?.date
  );
  if (substituteLesson) {
    await substituteLesson.lesson.update({
      substituteTeacherId: userModels.dmitry.id,
    });
  }

  // --- Посещаемость и зарплата ---
  const salaryAcc = {};
  const nowTime = getZonedNow(TZ).time;
  for (const group of GROUPS) {
    const course = COURSES.find((c) => c.key === group.course);
    const childKeys = LINKS.filter(([, g]) => g === group.key).map(([c]) => c);
    let lessonIndex = 0;

    for (const item of groupLessons[group.key]) {
      const lessonStarted =
        item.date < today ||
        (item.date === today && item.startTime < nowTime);
      if (!lessonStarted) continue;

      const freshLesson = await Lesson.findByPk(item.lesson.id);
      if (freshLesson.is_cancelled) continue;

      let present = 0;
      for (const childKey of childKeys) {
        const status = attendanceStatus(childKey, lessonIndex);
        await Attendance.create({
          tenantId,
          lessonId: item.lesson.id,
          childId: childModels[childKey].id,
          status,
        });
        if (status === 'present') present += 1;
      }

      if (present > 0) {
        const period = monthOf(item.date);
        const key = `${group.teacher}|${period}`;
        salaryAcc[key] = (salaryAcc[key] || 0) + present * course.price * 0.4;
      }

      lessonIndex += 1;
    }
  }

  // --- Категории финансов ---
  const categoryModels = {};
  for (const category of CATEGORIES) {
    categoryModels[category.key] = await FinanceCategory.create({
      tenantId,
      type: category.type,
      name: category.name,
      sortOrder: category.sortOrder,
      isActive: true,
    });
  }

  // --- Начисления ---
  const charges = [];
  for (const [childKey, groupKey] of LINKS) {
    const group = GROUPS.find((g) => g.key === groupKey);
    const branch = BRANCHES.find((b) => b.key === group.branch);
    const course = COURSES.find((c) => c.key === group.course);
    const startDate = addDays(today, branch.startOffset);

    const periods =
      branch.key === 'central'
        ? [
            {
              period: monthOf(startDate),
              factor: monthFactor(startDate, monthOf(startDate)),
              label: `с ${shortDate(startDate)}`,
            },
            {
              period: monthOf(today),
              factor: 1,
              label: 'полный месяц',
            },
          ]
        : [
            {
              period: monthOf(today),
              factor: monthFactor(startDate, monthOf(today)),
              label: `с ${shortDate(startDate)}`,
            },
          ];

    for (const { period, factor, label } of periods) {
      const amount = Math.max(100, round10(course.price * factor));
      const charge = await FinanceCharge.create({
        tenantId,
        branchId: branchModels[branch.key].id,
        childId: childModels[childKey].id,
        groupId: groupModels[groupKey].id,
        period,
        amount,
        comment: `Оплата за ${period} (${label})`,
        createdBy: userModels.admin.id,
      });
      charges.push({
        charge,
        childKey,
        branch,
        period,
        amount,
        startDate,
      });
    }
  }

  // --- Оплаты (часть полных, часть частичных, часть долгов) ---
  for (let index = 0; index < charges.length; index += 1) {
    const item = charges[index];
    const pattern = (index * 7 + 3) % 10;

    let amount = 0;
    if (pattern < 6) amount = item.amount;
    else if (pattern < 8) amount = round10(item.amount / 2);

    if (amount > 0) {
      const periodStart =
        item.period === monthOf(item.startDate)
          ? item.startDate
          : `${item.period}-01`;
      let occurredAt = addDays(periodStart, 3);
      if (occurredAt > today) occurredAt = today;

      const method = ['card', 'cash', 'transfer'][index % 3];
      const childName = CHILDREN.find((c) => c.key === item.childKey);

      const payment = await FinancePayment.create({
        tenantId,
        branchId: branchModels[item.branch.key].id,
        childId: childModels[item.childKey].id,
        chargeId: item.charge.id,
        amount,
        occurredAt,
        method,
        createdBy: userModels.admin.id,
      });

      const transaction = await FinanceTransaction.create({
        tenantId,
        branchId: branchModels[item.branch.key].id,
        type: 'income',
        categoryId: categoryModels.tuition.id,
        amount,
        occurredAt,
        method,
        comment: `Оплата занятий: ${childName.name} ${childName.surname}`,
        source: 'payment',
        sourceId: payment.id,
        period: item.period,
        createdBy: userModels.admin.id,
      });

      await payment.update({ transactionId: transaction.id });
    }
  }

  // --- Прочие доходы ---
  await FinanceTransaction.create({
    tenantId,
    branchId: branchModels.central.id,
    type: 'income',
    categoryId: categoryModels.masterclass.id,
    amount: 6000,
    occurredAt: addDays(today, -15),
    method: 'cash',
    comment: 'Мастер-класс по робототехнике для новых детей',
    source: 'manual',
    createdBy: userModels.admin.id,
  });

  // --- Расходы ---
  const expenses = [
    {
      key: 'rent',
      branch: 'central',
      amount: 6000,
      daysAgo: 28,
      comment: 'Аренда за октябрь (3 дня)',
    },
    {
      key: 'utilities',
      branch: 'central',
      amount: 1500,
      daysAgo: 28,
      comment: 'Коммунальные услуги за октябрь',
    },
    {
      key: 'internet',
      branch: 'central',
      amount: 1500,
      daysAgo: 27,
      comment: 'Интернет за октябрь',
    },
    {
      key: 'advertising',
      branch: 'central',
      amount: 2000,
      daysAgo: 26,
      comment: 'Реклама открытия филиала',
    },
    {
      key: 'cleaning',
      branch: 'central',
      amount: 1500,
      daysAgo: 25,
      comment: 'Уборка перед открытием',
    },
    {
      key: 'inventory',
      branch: 'central',
      amount: 45000,
      daysAgo: 35,
      comment: 'Закупка оборудования и мебели',
    },
    {
      key: 'rent',
      branch: 'central',
      amount: 60000,
      daysAgo: 3,
      comment: 'Аренда за ноябрь',
    },
    {
      key: 'utilities',
      branch: 'central',
      amount: 8000,
      daysAgo: 3,
      comment: 'Коммунальные услуги за ноябрь',
    },
    {
      key: 'internet',
      branch: 'central',
      amount: 1500,
      daysAgo: 2,
      comment: 'Интернет за ноябрь',
    },
    {
      key: 'advertising',
      branch: 'central',
      amount: 4000,
      daysAgo: 2,
      comment: 'Реклама в соцсетях',
    },
    {
      key: 'cleaning',
      branch: 'central',
      amount: 3000,
      daysAgo: 4,
      comment: 'Уборка за ноябрь',
    },
    {
      key: 'inventory',
      branch: 'central',
      amount: 12000,
      daysAgo: 5,
      comment: 'Докупили расходники и канцелярию',
    },
    {
      key: 'rent',
      branch: 'north',
      amount: 16000,
      daysAgo: 6,
      comment: 'Аренда за ноябрь (с 22.11)',
    },
    {
      key: 'utilities',
      branch: 'north',
      amount: 2500,
      daysAgo: 6,
      comment: 'Коммунальные услуги нового филиала',
    },
    {
      key: 'internet',
      branch: 'north',
      amount: 1500,
      daysAgo: 5,
      comment: 'Интернет нового филиала',
    },
    {
      key: 'advertising',
      branch: 'north',
      amount: 3000,
      daysAgo: 5,
      comment: 'Открытие филиала: листовки и баннер',
    },
    {
      key: 'inventory',
      branch: 'north',
      amount: 18000,
      daysAgo: 10,
      comment: 'Оборудование и мебель для нового филиала',
    },
  ];

  for (const expense of expenses) {
    await FinanceTransaction.create({
      tenantId,
      branchId: branchModels[expense.branch].id,
      type: 'expense',
      categoryId: categoryModels[expense.key].id,
      amount: expense.amount,
      occurredAt: addDays(today, -expense.daysAgo),
      method: 'transfer',
      comment: expense.comment,
      source: 'manual',
      createdBy: userModels.admin.id,
    });
  }

  // --- Зарплата по фактической посещаемости ---
  for (const [key, amount] of Object.entries(salaryAcc)) {
    const [teacherKey, period] = key.split('|');
    const salaryDate =
      lastDayOfMonth(period) > today ? today : lastDayOfMonth(period);
    await FinanceTransaction.create({
      tenantId,
      branchId: null,
      type: 'expense',
      categoryId: categoryModels.salary.id,
      amount: Math.round(amount),
      occurredAt: salaryDate,
      method: 'transfer',
      comment: `Зарплата за ${period} — ${userModels[teacherKey].name}`,
      source: 'salary',
      period,
      createdBy: userModels.admin.id,
    });
  }

  // --- Имущество: категории и номенклатура ---
  const inventoryCategoryModels = {};
  for (const category of INVENTORY_CATEGORIES) {
    inventoryCategoryModels[category.key] = await InventoryCategory.create({
      tenantId,
      name: category.name,
      sortOrder: category.sortOrder,
      isActive: true,
    });
  }

  const inventoryItemModels = {};
  for (const item of INVENTORY_ITEMS) {
    inventoryItemModels[item.key] = await InventoryItem.create({
      tenantId,
      categoryId: inventoryCategoryModels[item.category].id,
      name: item.name,
      kind: item.kind,
      unit: item.unit,
      price: item.price,
      minQuantity: item.minQuantity,
      isActive: true,
    });
  }

  let inventoryCounter = 0;
  const createUnit = async (itemKey, branchKey, options = {}) => {
    inventoryCounter += 1;
    const item = inventoryItemModels[itemKey];
    const branch = branchModels[branchKey];
    const responsible =
      branchKey === 'central' ? userModels.anna : userModels.dmitry;
    const purchaseDate =
      options.purchaseDate ||
      addDays(today, branchKey === 'central' ? -35 : -10);

    const unit = await InventoryUnit.create({
      tenantId,
      itemId: item.id,
      branchId: branch.id,
      inventoryNumber: `ИНВ-${String(inventoryCounter).padStart(6, '0')}`,
      serialNumber: options.serialNumber || null,
      status: options.status || 'in_use',
      condition: options.condition || 'good',
      location:
        options.location ||
        (branchKey === 'central' ? 'Кабинет 1' : 'Кабинет 2'),
      responsibleUserId: responsible.id,
      purchaseDate,
      price: item.price,
      supplier: 'ООО «ТехноСнаб»',
      warrantyUntil: addDays(purchaseDate, 365),
      note: options.note || null,
    });

    await InventoryMovement.create({
      tenantId,
      kind: 'receipt',
      itemId: item.id,
      unitId: unit.id,
      quantity: 1,
      toBranchId: branch.id,
      price: item.price,
      documentNumber: `ПН-${1000 + inventoryCounter}`,
      occurredAt: atNoon(purchaseDate),
      comment: 'Приход оборудования',
      createdBy: userModels.admin.id,
    });

    return unit;
  };

  const centralLaptops = [];
  for (let i = 0; i < 3; i += 1) {
    centralLaptops.push(
      await createUnit('laptop', 'central', {
        serialNumber: `SN-2026-${String(i + 1).padStart(4, '0')}`,
        status: i === 1 ? 'repair' : 'in_use',
        condition: i === 1 ? 'wear' : 'good',
        location: 'Кабинет 1',
      })
    );
  }

  await createUnit('projector', 'central', {
    serialNumber: 'PRJ-2026-001',
    location: 'Кабинет 1',
  });

  const centralRobots = [];
  for (let i = 0; i < 8; i += 1) {
    centralRobots.push(
      await createUnit('robot', 'central', {
        serialNumber: `RB-2026-${String(i + 1).padStart(3, '0')}`,
        location: 'Кабинет робототехники',
      })
    );
  }

  await createUnit('printer', 'central', {
    serialNumber: 'PRN-2026-001',
    location: 'Кабинет 1',
  });

  for (let i = 0; i < 6; i += 1) {
    await createUnit('table', 'central', {
      location: 'Кабинет 1',
    });
  }

  const centralChairs = [];
  for (let i = 0; i < 12; i += 1) {
    centralChairs.push(
      await createUnit('chair', 'central', {
        status: i === 11 ? 'written_off' : 'in_use',
        condition: i === 11 ? 'broken' : 'good',
        location: 'Кабинет 1',
        note: i === 11 ? 'Сломана спинка' : null,
      })
    );
  }

  await createUnit('laptop', 'north', {
    serialNumber: 'SN-2026-0101',
    location: 'Кабинет 2',
  });

  await createUnit('projector', 'north', {
    serialNumber: 'PRJ-2026-002',
    location: 'Кабинет 2',
  });

  for (let i = 0; i < 4; i += 1) {
    await createUnit('robot', 'north', {
      serialNumber: `RB-2026-1${String(i + 1).padStart(2, '0')}`,
      location: 'Кабинет 2',
    });
  }

  for (let i = 0; i < 4; i += 1) {
    await createUnit('table', 'north', {
      location: 'Кабинет 2',
    });
  }

  for (let i = 0; i < 8; i += 1) {
    await createUnit('chair', 'north', {
      location: 'Кабинет 2',
    });
  }

  // --- Расходники: остатки и приходы ---
  const createBalance = async (itemKey, branchKey, quantity, daysAgo) => {
    const item = inventoryItemModels[itemKey];
    const branch = branchModels[branchKey];
    const purchaseDate = addDays(today, daysAgo);

    await InventoryBalance.create({
      tenantId,
      itemId: item.id,
      branchId: branch.id,
      quantity,
    });

    await InventoryMovement.create({
      tenantId,
      kind: 'receipt',
      itemId: item.id,
      quantity,
      toBranchId: branch.id,
      price: item.price,
      documentNumber: `ПН-${2000 + inventoryCounter}`,
      occurredAt: atNoon(purchaseDate),
      comment: 'Приход расходников',
      createdBy: userModels.admin.id,
    });
  };

  await createBalance('paper', 'central', 12, -35);
  await createBalance('markers', 'central', 30, -35);
  await createBalance('wipes', 'central', 8, -20);
  await createBalance('glue', 'central', 25, -20);
  await createBalance('paper', 'north', 3, -10);
  await createBalance('markers', 'north', 4, -10);
  await createBalance('wipes', 'north', 2, -10);
  await createBalance('glue', 'north', 10, -10);

  // --- Перемещение оборудования между филиалами ---
  for (const unit of centralRobots.slice(0, 2)) {
    await unit.update({
      branchId: branchModels.north.id,
      responsibleUserId: userModels.dmitry.id,
      location: 'Кабинет 2',
    });
    await InventoryMovement.create({
      tenantId,
      kind: 'transfer',
      itemId: unit.itemId,
      unitId: unit.id,
      quantity: 1,
      fromBranchId: branchModels.central.id,
      toBranchId: branchModels.north.id,
      occurredAt: atNoon(addDays(today, -6)),
      comment: 'Передача двух конструкторов в новый филиал',
      createdBy: userModels.admin.id,
    });
  }

  // --- Списание и ремонт ---
  const brokenChair = centralChairs[11];
  await InventoryMovement.create({
    tenantId,
    kind: 'write_off',
    itemId: brokenChair.itemId,
    unitId: brokenChair.id,
    quantity: 1,
    fromBranchId: branchModels.central.id,
    occurredAt: atNoon(addDays(today, -12)),
    comment: 'Сломана спинка, списано',
    createdBy: userModels.admin.id,
  });

  const centralProjector = await InventoryUnit.findOne({
    where: { tenantId, itemId: inventoryItemModels.projector.id, branchId: branchModels.central.id },
  });
  if (centralProjector) {
    await centralProjector.update({ status: 'repair', condition: 'wear' });
    await InventoryMovement.create({
      tenantId,
      kind: 'repair',
      itemId: centralProjector.itemId,
      unitId: centralProjector.id,
      quantity: 1,
      occurredAt: atNoon(addDays(today, -9)),
      comment: 'Мерцает изображение, отдан в ремонт',
      createdBy: userModels.anna.id,
    });
  }

  // --- Заявки педагогов ---
  const issues = [
    {
      branch: 'central',
      item: 'projector',
      unit: centralProjector,
      type: 'breakdown',
      comment: 'Проектор мерцает, мешает показывать презентации',
      status: 'resolved',
      createdBy: userModels.anna,
      resolvedBy: userModels.admin,
      resolutionComment: 'Заменили кабель, проектор снова в работе',
      daysAgo: 9,
    },
    {
      branch: 'north',
      item: 'markers',
      type: 'need_purchase',
      comment: 'Заканчиваются маркеры для творческой мастерской',
      status: 'in_progress',
      createdBy: userModels.dmitry,
      daysAgo: 4,
    },
    {
      branch: 'central',
      item: 'paper',
      type: 'need_purchase',
      comment: 'Бумага для принтера заканчивается, нужно докупить',
      status: 'new',
      createdBy: userModels.anna,
      daysAgo: 2,
    },
    {
      branch: 'central',
      item: 'robot',
      type: 'missing',
      comment: 'В одном конструкторе не хватает детали',
      status: 'resolved',
      createdBy: userModels.anna,
      resolvedBy: userModels.admin,
      resolutionComment: 'Деталь нашли в другом наборе',
      daysAgo: 14,
    },
  ];

  for (const issue of issues) {
    await InventoryIssue.create({
      tenantId,
      branchId: branchModels[issue.branch].id,
      itemId: inventoryItemModels[issue.item].id,
      unitId: issue.unit ? issue.unit.id : null,
      type: issue.type,
      comment: issue.comment,
      status: issue.status,
      createdBy: issue.createdBy.id,
      resolvedBy: issue.resolvedBy ? issue.resolvedBy.id : null,
      resolvedAt: issue.resolvedBy
        ? atNoon(addDays(today, -Math.max(0, issue.daysAgo - 2)))
        : null,
      resolutionComment: issue.resolutionComment || null,
    });
  }

  // Проектор вернулся из ремонта — история должна быть непротиворечивой
  if (centralProjector) {
    await centralProjector.update({ status: 'in_use', condition: 'good' });
    await InventoryMovement.create({
      tenantId,
      kind: 'return',
      itemId: centralProjector.itemId,
      unitId: centralProjector.id,
      quantity: 1,
      occurredAt: atNoon(addDays(today, -7)),
      comment: 'Вернулся из ремонта после замены кабеля',
      createdBy: userModels.admin.id,
    });
  }

  // --- Чаты ---
  const chatIdFor = (a, b) => [String(a), String(b)].sort().join('_');

  const chatMessages = [
    {
      from: 'parent1',
      to: 'admin',
      daysAgo: 6,
      text: 'Здравствуйте! Миша завтра будет на робототехнике, но опоздает на 10 минут.',
      isRead: true,
    },
    {
      from: 'admin',
      to: 'parent1',
      daysAgo: 6,
      text: 'Добрый день! Хорошо, отметим. Спасибо, что предупредили.',
      isRead: true,
    },
    {
      from: 'parent1',
      to: 'admin',
      daysAgo: 3,
      text: 'Подскажите, оплата за ноябрь уже прошла?',
      isRead: false,
    },
    {
      from: 'admin',
      to: 'parent1',
      daysAgo: 3,
      text: 'Екатерина Андреевна, оплата за ноябрь прошла, чек отправим в чат.',
      isRead: true,
    },
    {
      from: 'parent1',
      to: 'admin',
      daysAgo: 1,
      text: 'Соня приболела, на этой неделе пропустим шахматы.',
      isRead: false,
    },
    {
      from: 'parent2',
      to: 'admin',
      daysAgo: 5,
      text: 'Здравствуйте! Артём первый раз в центре, волнуется. Можно прийти на 10 минут раньше?',
      isRead: true,
    },
    {
      from: 'admin',
      to: 'parent2',
      daysAgo: 5,
      text: 'Конечно! Педагог встретит вас и покажет кабинет.',
      isRead: true,
    },
    {
      from: 'parent2',
      to: 'admin',
      daysAgo: 2,
      text: 'Спасибо, Артёму очень понравилось. Полину тоже запишите в мастерскую.',
      isRead: false,
    },
    {
      from: 'admin',
      to: 'anna',
      daysAgo: 4,
      text: 'Анна Викторовна, в среду в 17:30 у вас творческая мастерская в новом филиале.',
      isRead: true,
    },
    {
      from: 'anna',
      to: 'admin',
      daysAgo: 4,
      text: 'Да, помню. Материалы уже отвезли?',
      isRead: true,
    },
    {
      from: 'admin',
      to: 'anna',
      daysAgo: 4,
      text: 'Да, всё на месте. Спасибо!',
      isRead: true,
    },
    {
      from: 'anna',
      to: 'parent1',
      daysAgo: 12,
      text: 'Миша сегодня молодец, собрал робота быстрее всех!',
      isRead: true,
    },
    {
      from: 'parent1',
      to: 'anna',
      daysAgo: 12,
      text: 'Спасибо, очень приятно!',
      isRead: true,
    },
  ];

  for (const item of chatMessages) {
    const sender = userModels[item.from];
    const receiver = userModels[item.to];
    const message = await Message.create({
      tenant_id: tenantId,
      chat_id: chatIdFor(sender.id, receiver.id),
      sender_id: sender.id,
      content: item.text,
      is_read: item.isRead,
      is_system: false,
    });
    const hour = String(9 + (message.id % 10)).padStart(2, '0');
    const date = new Date(
      `${addDays(today, -item.daysAgo)}T${hour}:15:00Z`
    );
    await sequelize.query(
      'UPDATE messages SET created_at = :date, updated_at = :date WHERE id = :id',
      { replacements: { date, id: message.id } }
    );
  }

  // Системная рассылка родителю о ближайшем занятии
  const nextRoboticsLesson = groupLessons['robotics-79'].find(
    (item) => item.date >= today
  );
  if (nextRoboticsLesson) {
    const broadcast = await Message.create({
      tenant_id: tenantId,
      chat_id: `broadcast_${userModels.parent1.id}`,
      sender_id: userModels.admin.id,
      content:
        'Напоминаем: завтра занятие по робототехнике в 17:00. Подтвердите, пожалуйста, что ребёнок придёт.',
      is_read: false,
      is_system: false,
      metadata: {
        lesson_intent: true,
        lessonId: nextRoboticsLesson.lesson.id,
      },
    });
    const date = new Date(`${addDays(today, -1)}T18:00:00Z`);
    await sequelize.query(
      'UPDATE messages SET created_at = :date, updated_at = :date WHERE id = :id',
      { replacements: { date, id: broadcast.id } }
    );
  }

  // --- Уведомления ---
  const notifications = [
    {
      user: 'parent1',
      title: 'Напоминание об оплате',
      body: 'Напоминаем, что до 5 декабря нужно оплатить занятия за декабрь.',
      type: 'payment',
      isRead: false,
      daysAgo: 1,
    },
    {
      user: 'parent1',
      title: 'Занятие перенесено',
      body: 'Занятие по шахматам в среду перенесено на четверг, 16:00.',
      type: 'schedule',
      isRead: true,
      daysAgo: 3,
    },
    {
      user: 'parent2',
      title: 'Добро пожаловать в центр',
      body: 'Спасибо, что выбрали нас! Если будут вопросы — напишите администратору.',
      type: 'system',
      isRead: true,
      daysAgo: 7,
    },
    {
      user: 'anna',
      title: 'Новая группа',
      body: 'Вам назначена группа «Творческая мастерская» в филиале «Северный».',
      type: 'system',
      isRead: false,
      daysAgo: 8,
    },
  ];

  for (const item of notifications) {
    const notification = await Notification.create({
      tenant_id: tenantId,
      user_id: userModels[item.user].id,
      title: item.title,
      body: item.body,
      type: item.type,
      is_read: item.isRead,
    });
    const date = new Date(`${addDays(today, -item.daysAgo)}T11:30:00Z`);
    await sequelize.query(
      'UPDATE notifications SET created_at = :date, updated_at = :date WHERE id = :id',
      { replacements: { date, id: notification.id } }
    );
  }

  // --- Ответы родителей на ближайшие занятия ---
  for (const group of GROUPS) {
    const childKeys = LINKS.filter(([, g]) => g === group.key).map(([c]) => c);
    const future = groupLessons[group.key]
      .filter((item) => item.date >= today)
      .slice(0, 2);

    for (let f = 0; f < future.length; f += 1) {
      for (let c = 0; c < childKeys.length; c += 1) {
        if ((f + c) % 2 === 1) continue;
        const childKey = childKeys[c];
        const parentKey = CHILDREN.find((x) => x.key === childKey).parent;
        const status = (f + c) % 3 === 0 ? 'yes' : 'no';

        await LessonResponse.findOrCreate({
          where: {
            lesson_id: future[f].lesson.id,
            child_id: childModels[childKey].id,
          },
          defaults: {
            tenant_id: tenantId,
            parent_id: userModels[parentKey].id,
            admin_id: userModels.admin.id,
            status,
            notified_at: new Date(`${addDays(today, -1)}T18:00:00Z`),
            responded_at: new Date(`${addDays(today, -1)}T18:20:00Z`),
            timeout_notified: false,
          },
        });
      }
    }
  }

  return {
    tenant,
    counts: {
      users: USERS.length,
      children: CHILDREN.length,
      branches: BRANCHES.length,
      courses: COURSES.length,
      groups: GROUPS.length,
      lessons: Object.values(groupLessons).reduce(
        (sum, list) => sum + list.length,
        0
      ),
      charges: charges.length,
      inventoryUnits: inventoryCounter,
    },
  };
}

// ---------------------------------------------------------------------------
// Запуск
// ---------------------------------------------------------------------------
async function main() {
  const counts = plannedCounts();

  console.log('=====================================================');
  console.log(' Демо-центр «Педагог»');
  console.log(` Сегодня (Иркутск): ${today}`);
  console.log('=====================================================');
  console.log(` Пользователей:      ${counts.users}`);
  console.log(` Детей:              ${counts.children}`);
  console.log(` Филиалов:           ${counts.branches}`);
  console.log(` Курсов:             ${counts.courses}`);
  console.log(` Групп:              ${counts.groups}`);
  console.log(` Занятий:            ~${counts.lessons}`);
  console.log(` Начислений:         ~${counts.charges}`);
  console.log(` Единиц имущества:   ~${counts.inventoryUnits}`);
  console.log('=====================================================');

  let existing = await Tenant.findOne({ where: { slug: TENANT_SLUG } });

  if (existing && !(existing.settings && existing.settings.isDemo)) {
    console.error(
      `Тенант «${TENANT_SLUG}» уже существует и не помечен как демо. ` +
        'Удаление запрещено, чтобы не задеть реальный центр.'
    );
    process.exit(1);
  }

  if (REMOVE) {
    if (!existing) {
      console.log('Демо-центра нет — удалять нечего.');
      process.exit(0);
    }
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DANGEROUS_SCRIPTS !== '1') {
      console.error('Отказ: на проде нужен ALLOW_DANGEROUS_SCRIPTS=1');
      process.exit(1);
    }
    await wipeTenantData(existing.id);
    await existing.destroy();
    console.log('Демо-центр удалён.');
    process.exit(0);
  }

  if (DRY) {
    if (existing) {
      console.log(
        `Демо-центр уже существует (id ${existing.id}). ` +
          'Для пересоздания: --reset, для удаления: --remove.'
      );
    } else {
      console.log('Проверка пройдена: можно создавать.');
    }
    console.log('Режим --dry-run: данные не записывались.');
    process.exit(0);
  }

  if (!YES) {
    console.error(
      'Укажите режим: --dry-run (проверка), --yes (создать), --remove (удалить).'
    );
    process.exit(1);
  }

  if (
    process.env.NODE_ENV === 'production' &&
    process.env.ALLOW_DANGEROUS_SCRIPTS !== '1'
  ) {
    console.error(
      'Отказ: на проде нужен ALLOW_DANGEROUS_SCRIPTS=1 (создание данных в рабочей базе).'
    );
    process.exit(1);
  }

  if (existing) {
    if (!RESET) {
      console.error(
        'Демо-центр уже существует. Используйте --reset (пересоздать) или --remove (удалить).'
      );
      process.exit(1);
    }
    await wipeTenantData(existing.id);
    await existing.destroy();
    existing = null;
    console.log('Старый демо-центр удалён, создаю заново.');
  }

  const result = await seedDemoCenter();

  console.log('=====================================================');
  console.log(' Демо-центр создан');
  console.log('=====================================================');
  console.log(` ID: ${result.tenant.id}`);
  console.log(` Slug: ${TENANT_SLUG}`);
  console.log(` Занятий: ${result.counts.lessons}`);
  console.log(` Начислений: ${result.counts.charges}`);
  console.log(` Единиц имущества: ${result.counts.inventoryUnits}`);
  console.log('-----------------------------------------------------');
  console.log(' Доступы (вход по логину):');
  for (const user of USERS) {
    console.log(`  ${user.role.padEnd(9)} ${user.username} / ${user.password}`);
  }
  console.log('-----------------------------------------------------');
  console.log(' Админка:  https://admin.juurnal.ru');
  console.log(' Кабинет:  https://app.juurnal.ru');
  console.log(' Тенант:   ' + TENANT_NAME + ' (демо, реальные данные не затронуты)');
  console.log('=====================================================');
}

main()
  .then(async () => {
    await sequelize.close();
    process.exit(0);
  })
  .catch(async (error) => {
    console.error('Ошибка создания демо-центра:', error);
    try {
      await sequelize.close();
    } catch (_) {
      /* noop */
    }
    process.exit(1);
  });
