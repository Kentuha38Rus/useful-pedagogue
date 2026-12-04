const { Op } = require('sequelize');
const {
  FinanceTransaction,
  FinanceCategory,
  FinanceCharge,
  FinancePayment,
  Child,
  Group,
  Course,
  Branch,
  Lesson,
  Attendance,
  User,
} = require('../models');

const toMoney = (value) => {
  const number = Number(value);
  return Number.isFinite(number)
    ? Math.round(number * 100) / 100
    : 0;
};

const dateOnly = (value) => String(value || '').slice(0, 10);
const monthOf = (value) => String(value || '').slice(0, 7);
const fullName = (person) =>
  person
    ? [person.surname, person.name].filter(Boolean).join(' ') ||
      person.name ||
      'Без имени'
    : 'Без имени';

const ATTENDANCE_LABELS = {
  present: 'Присутствовал',
  late: 'Опоздал',
  absent: 'Отсутствовал',
};

const SOURCE_LABELS = {
  manual: 'Ручная операция',
  payment: 'Оплата родителя',
  salary: 'Зарплата',
  inventory: 'Закупка имущества',
};

const addMoney = (row, field, value) => {
  row[field] = toMoney((row[field] || 0) + toMoney(value));
};

const ensureMapRow = (map, key, factory) => {
  if (!map.has(key)) map.set(key, factory());
  return map.get(key);
};

/**
 * Раскладывает сумму месячного начисления по посещённым занятиям.
 * Сумма деталей всегда равна сумме начисления.
 */
function splitChargeByLessons(charge, lessons, attendanceByLesson) {
  const amount = toMoney(charge.amount);
  const course = charge.group?.course || null;
  const basePrice = Number(course?.price || 0);

  let targetLessons = [];
  if (charge.lessonId) {
    const lesson = lessons.find((item) => String(item.id) === String(charge.lessonId));
    if (lesson) targetLessons = [lesson];
  } else {
    targetLessons = lessons.filter((lesson) => {
      const status = attendanceByLesson.get(String(lesson.id));
      return status === 'present' || status === 'late';
    });
  }

  // Если занятий нет — показываем начисление отдельной строкой,
  // чтобы деньги не потерялись в отчёте.
  if (targetLessons.length === 0) {
    return [
      {
        lessonId: null,
        date: charge.period ? `${charge.period}-01` : null,
        startTime: null,
        endTime: null,
        attendance: null,
        amount,
        weight: 1,
      },
    ];
  }

  const weighted = targetLessons.map((lesson) => {
    const snapshot = Number(lesson.priceSnapshot);
    const weight =
      Number.isFinite(snapshot) && snapshot > 0
        ? snapshot
        : basePrice > 0
        ? basePrice
        : 1;
    return {
      lessonId: lesson.id,
      date: lesson.date,
      startTime: lesson.startTime,
      endTime: lesson.endTime,
      attendance: attendanceByLesson.get(String(lesson.id)) || null,
      amount: 0,
      weight,
    };
  });

  const totalWeight = weighted.reduce((sum, row) => sum + row.weight, 0) || 1;
  const totalCents = Math.round(amount * 100);
  let assignedCents = 0;

  weighted.forEach((row, index) => {
    const cents =
      index === weighted.length - 1
        ? totalCents - assignedCents
        : Math.round((totalCents * row.weight) / totalWeight);
    row.amount = toMoney(cents / 100);
    assignedCents += cents;
  });

  return weighted;
}

async function getFinanceAnalytics({
  tenantId,
  from,
  to,
  branchId = null,
  courseId = null,
  childId = null,
}) {
  const txWhere = {
    tenantId,
    occurredAt: { [Op.between]: [from, to] },
  };
  if (branchId) txWhere.branchId = branchId;

  const chargeWhere = {
    tenantId,
    period: {
      [Op.between]: [monthOf(from), monthOf(to)],
    },
  };
  if (branchId) chargeWhere.branchId = branchId;
  if (childId) chargeWhere.childId = childId;

  const paymentWhere = {
    tenantId,
    occurredAt: { [Op.between]: [from, to] },
  };
  if (branchId) paymentWhere.branchId = branchId;
  if (childId) paymentWhere.childId = childId;

  const [transactions, charges, rawPayments, allChildren, allCourses] =
    await Promise.all([
      FinanceTransaction.findAll({
        where: txWhere,
        include: [
          {
            model: FinanceCategory,
            as: 'category',
            attributes: ['id', 'name', 'type'],
          },
          { model: Branch, as: 'branch', attributes: ['id', 'name'] },
          { model: User, as: 'author', attributes: ['id', 'name'] },
        ],
        order: [
          ['occurredAt', 'DESC'],
          ['createdAt', 'DESC'],
        ],
      }),
      FinanceCharge.findAll({
        where: chargeWhere,
        include: [
          { model: Child, as: 'child', attributes: ['id', 'name', 'surname'] },
          {
            model: Group,
            as: 'group',
            required: Boolean(courseId),
            where: courseId ? { tenantId, courseId } : undefined,
            include: [
              { model: Course, as: 'course', attributes: ['id', 'name', 'price'] },
              { model: Branch, as: 'branch', attributes: ['id', 'name'] },
            ],
          },
          {
            model: Branch,
            as: 'branch',
            attributes: ['id', 'name'],
          },
          {
            model: Lesson,
            as: 'lesson',
            attributes: ['id', 'date', 'startTime', 'endTime'],
            required: false,
          },
        ],
        order: [['period', 'ASC'], ['createdAt', 'ASC']],
      }),
      FinancePayment.findAll({
        where: paymentWhere,
        include: [
          { model: Child, as: 'child', attributes: ['id', 'name', 'surname'] },
          {
            model: FinanceCharge,
            as: 'charge',
            required: false,
            include: [
              {
                model: Group,
                as: 'group',
                include: [
                  {
                    model: Course,
                    as: 'course',
                    attributes: ['id', 'name', 'price'],
                  },
                  { model: Branch, as: 'branch', attributes: ['id', 'name'] },
                ],
              },
            ],
          },
          { model: Branch, as: 'branch', attributes: ['id', 'name'] },
        ],
        order: [
          ['occurredAt', 'ASC'],
          ['createdAt', 'ASC'],
        ],
      }),
      Child.findAll({
        where: { tenantId },
        attributes: ['id', 'name', 'surname'],
        order: [['surname', 'ASC'], ['name', 'ASC']],
      }),
      Course.findAll({
        where: { tenantId },
        attributes: ['id', 'name'],
        order: [['name', 'ASC']],
      }),
    ]);

  const payments = courseId
    ? rawPayments.filter(
        (payment) =>
          payment.charge?.group?.courseId === courseId ||
          String(payment.charge?.group?.courseId) === String(courseId)
      )
    : rawPayments;

  const chargeChildIds = [
    ...new Set(charges.map((charge) => String(charge.childId))),
  ];
  const chargeGroupIds = [
    ...new Set(charges.map((charge) => charge.groupId).filter(Boolean)),
  ];

  const lessons =
    chargeGroupIds.length > 0
      ? await Lesson.findAll({
          where: {
            tenantId,
            groupId: { [Op.in]: chargeGroupIds },
            date: { [Op.between]: [from, to] },
          },
          include: [
            {
              model: Group,
              as: 'group',
              include: [
                { model: Course, as: 'course', attributes: ['id', 'name', 'price'] },
                { model: Branch, as: 'branch', attributes: ['id', 'name'] },
              ],
            },
            {
              model: Attendance,
              as: 'attendances',
              required: false,
              where: chargeChildIds.length
                ? { childId: { [Op.in]: chargeChildIds } }
                : undefined,
              attributes: ['childId', 'status'],
            },
          ],
          order: [['date', 'ASC'], ['startTime', 'ASC']],
        })
      : [];

  const lessonsByGroup = new Map();
  for (const lesson of lessons) {
    const key = String(lesson.groupId);
    if (!lessonsByGroup.has(key)) lessonsByGroup.set(key, []);
    lessonsByGroup.get(key).push(lesson);
  }

  const detailRows = [];
  const chargeById = new Map(
    charges.map((charge) => [String(charge.id), charge])
  );

  for (const charge of charges) {
    const childName = fullName(charge.child);
    const groupLessons = charge.groupId
      ? lessonsByGroup.get(String(charge.groupId)) || []
      : [];
    const attendanceByLesson = new Map();
    for (const lesson of groupLessons) {
      const own = (lesson.attendances || []).find(
        (attendance) => String(attendance.childId) === String(charge.childId)
      );
      if (own) attendanceByLesson.set(String(lesson.id), own.status);
    }

    const parts = splitChargeByLessons(
      charge,
      groupLessons,
      attendanceByLesson
    );
    const group = charge.group;
    const course = group?.course || null;

    for (const part of parts) {
      detailRows.push({
        childId: charge.childId,
        childName,
        courseId: course?.id || null,
        courseName: course?.name || 'Курс не указан',
        groupId: group?.id || charge.groupId || null,
        groupName: group?.name || 'Без группы',
        lessonId: part.lessonId,
        date: part.date,
        startTime: part.startTime,
        endTime: part.endTime,
        attendance: part.attendance,
        attendanceLabel: part.attendance
          ? ATTENDANCE_LABELS[part.attendance] || part.attendance
          : 'Без отметки',
        charged: toMoney(part.amount),
        paid: 0,
        debt: 0,
        chargeId: charge.id,
        chargeSource: charge.source,
        chargeComment: charge.comment,
        period: charge.period,
      });
    }
  }

  // Оплаты распределяются по деталям начислений: сначала на конкретное
  // начисление, затем по самым ранним неоплаченным занятиям.
  const rowsByChild = new Map();
  for (const row of detailRows) {
    ensureMapRow(rowsByChild, String(row.childId), () => []).push(row);
  }
  for (const rows of rowsByChild.values()) {
    rows.sort((a, b) =>
      String(a.date || a.period || '').localeCompare(
        String(b.date || b.period || '')
      )
    );
  }

  const paymentInfoByTransaction = new Map();
  let unallocatedPayments = 0;

  for (const payment of payments) {
    const rows = rowsByChild.get(String(payment.childId)) || [];
    let candidates = payment.chargeId
      ? rows.filter((row) => String(row.chargeId) === String(payment.chargeId))
      : rows;
    // Если конкретное начисление не попало в период — не теряем оплату,
    // распределяем по доступным начислениям ребёнка.
    if (candidates.length === 0) candidates = rows;

    let remaining = toMoney(payment.amount);
    for (const row of candidates) {
      if (remaining <= 0) break;
      const need = toMoney(row.charged - row.paid);
      if (need <= 0) continue;
      const pay = Math.min(need, remaining);
      row.paid = toMoney(row.paid + pay);
      remaining = toMoney(remaining - pay);
    }
    unallocatedPayments = toMoney(unallocatedPayments + remaining);
    if (payment.transactionId) {
      paymentInfoByTransaction.set(String(payment.transactionId), payment);
    }
  }

  for (const row of detailRows) {
    row.debt = toMoney(row.charged - row.paid);
    row.isPaid = row.debt <= 0;
  }

  // ===== Агрегаты =====
  const byChildMap = new Map();
  const byCourseMap = new Map();
  const byLessonMap = new Map();
  const byBranchMap = new Map();
  const chargedByChild = new Map();
  const paidByChild = new Map();

  for (const row of detailRows) {
    const child = ensureMapRow(byChildMap, String(row.childId), () => ({
      childId: row.childId,
      childName: row.childName,
      charged: 0,
      paid: 0,
      debt: 0,
      lessons: new Set(),
      courses: new Set(),
      unallocated: 0,
    }));
    addMoney(child, 'charged', row.charged);
    addMoney(child, 'paid', row.paid);
    addMoney(child, 'debt', row.debt);
    if (row.lessonId) child.lessons.add(String(row.lessonId));
    if (row.courseId) child.courses.add(String(row.courseId));

    chargedByChild.set(
      row.childId,
      toMoney((chargedByChild.get(row.childId) || 0) + row.charged)
    );
    paidByChild.set(
      row.childId,
      toMoney((paidByChild.get(row.childId) || 0) + row.paid)
    );

    const course = ensureMapRow(
      byCourseMap,
      String(row.courseId || 'none'),
      () => ({
        courseId: row.courseId,
        courseName: row.courseName || 'Курс не указан',
        charged: 0,
        paid: 0,
        debt: 0,
        lessons: new Set(),
        children: new Set(),
      })
    );
    addMoney(course, 'charged', row.charged);
    addMoney(course, 'paid', row.paid);
    addMoney(course, 'debt', row.debt);
    if (row.lessonId) course.lessons.add(String(row.lessonId));
    if (row.childId) course.children.add(String(row.childId));

    if (row.lessonId) {
      const lesson = ensureMapRow(
        byLessonMap,
        String(row.lessonId),
        () => ({
          lessonId: row.lessonId,
          date: row.date,
          startTime: row.startTime,
          endTime: row.endTime,
          courseName: row.courseName,
          groupName: row.groupName,
          children: new Set(),
          charged: 0,
          paid: 0,
          debt: 0,
        })
      );
      addMoney(lesson, 'charged', row.charged);
      addMoney(lesson, 'paid', row.paid);
      addMoney(lesson, 'debt', row.debt);
      lesson.children.add(String(row.childId));
    }
  }

  // Оплаты, которые не удалось разложить по занятиям, всё равно видны
  // в общей сумме оплат и в строке ребёнка.
  for (const payment of payments) {
    const child = ensureMapRow(byChildMap, String(payment.childId), () => ({
      childId: payment.childId,
      childName: fullName(payment.child),
      charged: 0,
      paid: 0,
      debt: 0,
      lessons: new Set(),
      courses: new Set(),
      unallocated: 0,
    }));
    if (!child.childName) child.childName = fullName(payment.child);
    const rowPaid = paidByChild.get(payment.childId) || 0;
    const paymentTotal = toMoney(
      payments
        .filter((item) => String(item.childId) === String(payment.childId))
        .reduce((sum, item) => sum + toMoney(item.amount), 0)
    );
    child.unallocated = toMoney(Math.max(0, paymentTotal - rowPaid));
  }

  // ===== Деньги по операциям =====
  const monthlyMap = new Map();
  const categoryMap = { income: new Map(), expense: new Map() };
  const sourceMap = new Map();
  let income = 0;
  let expense = 0;

  for (const tx of transactions) {
    const amount = toMoney(tx.amount);
    const month = monthOf(tx.occurredAt);
    const monthRow = ensureMapRow(monthlyMap, month, () => ({
      month,
      income: 0,
      expense: 0,
      charged: 0,
      paid: 0,
    }));
    if (tx.type === 'income') {
      income = toMoney(income + amount);
      monthRow.income = toMoney(monthRow.income + amount);
    } else {
      expense = toMoney(expense + amount);
      monthRow.expense = toMoney(monthRow.expense + amount);
    }

    const categoryKey = tx.categoryId || 'none';
    const category = ensureMapRow(
      categoryMap[tx.type],
      categoryKey,
      () => ({
        categoryId: tx.categoryId,
        name: tx.category?.name || 'Без категории',
        amount: 0,
      })
    );
    addMoney(category, 'amount', amount);

    if (tx.type === 'expense') {
      const source = ensureMapRow(
        sourceMap,
        tx.source || 'manual',
        () => ({
          source: tx.source || 'manual',
          label: SOURCE_LABELS[tx.source] || 'Прочее',
          amount: 0,
        })
      );
      addMoney(source, 'amount', amount);
    }

    const branchKey = tx.branchId || 'none';
    const branch = ensureMapRow(byBranchMap, branchKey, () => ({
      branchId: tx.branchId,
      branchName: tx.branch?.name || 'Без филиала',
      income: 0,
      expense: 0,
      charged: 0,
      paid: 0,
      debt: 0,
    }));
    if (tx.type === 'income') branch.income = toMoney(branch.income + amount);
    else branch.expense = toMoney(branch.expense + amount);
  }

  for (const row of detailRows) {
    const charge = chargeById.get(String(row.chargeId));
    const branchId = charge?.branchId || charge?.group?.branchId || null;
    const key = branchId || 'none';
    const branch = ensureMapRow(byBranchMap, key, () => ({
      branchId,
      branchName: charge?.branch?.name || charge?.group?.branch?.name || 'Без филиала',
      income: 0,
      expense: 0,
      charged: 0,
      paid: 0,
      debt: 0,
    }));
    addMoney(branch, 'charged', row.charged);
    addMoney(branch, 'paid', row.paid);
    addMoney(branch, 'debt', row.debt);

    const monthKey = monthOf(row.date || row.period);
    if (monthKey) {
      const monthRow = ensureMapRow(monthlyMap, monthKey, () => ({
        month: monthKey,
        income: 0,
        expense: 0,
        charged: 0,
        paid: 0,
      }));
      addMoney(monthRow, 'charged', row.charged);
      addMoney(monthRow, 'paid', row.paid);
    }
  }

  const charged = toMoney(
    detailRows.reduce((sum, row) => sum + toMoney(row.charged), 0)
  );
  const paid = toMoney(
    payments.reduce((sum, payment) => sum + toMoney(payment.amount), 0)
  );
  const debt = toMoney(charged - paid);
  const lessonCount = new Set(
    detailRows.map((row) => row.lessonId).filter(Boolean)
  ).size;
  const childCount = new Set(detailRows.map((row) => row.childId)).size;

  const operations = transactions.map((tx) => {
    const payment = paymentInfoByTransaction.get(String(tx.id)) || null;
    const course =
      payment?.charge?.group?.course || null;
    return {
      id: tx.id,
      date: tx.occurredAt,
      type: tx.type,
      categoryName: tx.category?.name || 'Без категории',
      amount: toMoney(tx.amount),
      method: tx.method,
      source: tx.source,
      sourceLabel: SOURCE_LABELS[tx.source] || 'Прочее',
      branchName: tx.branch?.name || 'Без филиала',
      authorName: tx.author?.name || null,
      childName: payment ? fullName(payment.child) : null,
      courseName: course?.name || null,
      comment: tx.comment || null,
    };
  });

  const children = allChildren.map((child) => ({
    id: child.id,
    name: fullName(child),
  }));
  const courses = allCourses.map((course) => ({
    id: course.id,
    name: course.name,
  }));

  return {
    period: { from, to },
    filters: { branchId, courseId, childId },
    totals: {
      income,
      expense,
      profit: toMoney(income - expense),
      charged,
      paid,
      debt,
      collectionRate: charged > 0 ? toMoney((paid / charged) * 100) : 0,
      lessons: lessonCount,
      children: childCount,
      averageLessonIncome: lessonCount ? toMoney(paid / lessonCount) : 0,
      averageChildIncome: childCount ? toMoney(paid / childCount) : 0,
      unallocatedPayments,
    },
    monthly: Array.from(monthlyMap.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((row) => ({
        ...row,
        profit: toMoney(row.income - row.expense),
        charged: toMoney(row.charged),
        paid: toMoney(row.paid),
      })),
    byCategory: {
      income: Array.from(categoryMap.income.values()).sort(
        (a, b) => b.amount - a.amount
      ),
      expense: Array.from(categoryMap.expense.values()).sort(
        (a, b) => b.amount - a.amount
      ),
    },
    bySource: Array.from(sourceMap.values()).sort(
      (a, b) => b.amount - a.amount
    ),
    byBranch: Array.from(byBranchMap.values()).map((row) => ({
      ...row,
      profit: toMoney(row.income - row.expense),
    })),
    byCourse: Array.from(byCourseMap.values())
      .map((row) => ({
        ...row,
        lessons: row.lessons.size,
        children: row.children.size,
      }))
      .sort((a, b) => b.paid - a.paid || b.charged - a.charged),
    byChild: Array.from(byChildMap.values())
      .map((row) => ({
        ...row,
        lessons: row.lessons.size,
        courses: row.courses.size,
      }))
      .sort((a, b) => b.paid - a.paid || b.debt - a.debt),
    byLesson: Array.from(byLessonMap.values())
      .map((row) => ({
        ...row,
        children: row.children.size,
      }))
      .sort((a, b) => String(b.date).localeCompare(String(a.date))),
    details: detailRows.sort((a, b) =>
      String(b.date || b.period).localeCompare(String(a.date || a.period))
    ),
    operations,
    children,
    courses,
  };
}

module.exports = { getFinanceAnalytics };
