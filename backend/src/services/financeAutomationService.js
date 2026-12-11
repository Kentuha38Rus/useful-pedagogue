'use strict';

const { Op } = require('sequelize');
const {
  Group,
  Course,
  Child,
  Lesson,
  Attendance,
  FinanceCharge,
  FinancePayment,
  FinanceTransaction,
  Branch,
  User,
} = require('../models');
const { getOrCreateCategory, monthBounds } = require('./financeService');
const { computeSalaryReport } = require('./salaryService');
const { getTenantTimezone, getZonedNow } = require('../utils/timezone');

const toMoney = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : 0;
};

async function removeAttendancePayment(tenantId, chargeId) {
  const payment = await FinancePayment.findOne({
    where: { tenantId, chargeId, source: 'attendance' },
  });
  if (!payment) return;

  if (payment.transactionId) {
    await FinanceTransaction.destroy({
      where: { id: payment.transactionId, tenantId },
    });
  }
  await payment.destroy();
}

async function syncAttendancePayment({
  tenantId,
  charge,
  childName,
  occurredAt,
  adminId,
}) {
  const amount = toMoney(charge.amount);
  if (amount <= 0) {
    await removeAttendancePayment(tenantId, charge.id);
    return null;
  }

  let payment = await FinancePayment.findOne({
    where: { tenantId, chargeId: charge.id, source: 'attendance' },
  });

  if (payment) {
    await payment.update({
      amount,
      occurredAt,
      branchId: charge.branchId,
      comment: 'Оплата по посещаемости',
    });
    if (payment.transactionId) {
      await FinanceTransaction.update(
        {
          amount,
          occurredAt,
          branchId: charge.branchId,
          comment: `Оплата по посещаемости: ${childName}`,
        },
        { where: { id: payment.transactionId, tenantId } }
      );
    }
    return payment;
  }

  payment = await FinancePayment.create({
    tenantId,
    branchId: charge.branchId,
    childId: charge.childId,
    chargeId: charge.id,
    amount,
    occurredAt,
    method: 'other',
    source: 'attendance',
    comment: 'Оплата по посещаемости',
    createdBy: adminId,
  });

  const category = await getOrCreateCategory(
    tenantId,
    'income',
    'Оплата занятий'
  );
  const transaction = await FinanceTransaction.create({
    tenantId,
    branchId: charge.branchId,
    type: 'income',
    categoryId: category.id,
    amount,
    occurredAt,
    method: 'other',
    comment: `Оплата по посещаемости: ${childName}`,
    source: 'payment',
    sourceId: payment.id,
    period: charge.period,
    createdBy: adminId,
  });
  await payment.update({ transactionId: transaction.id });
  return payment;
}

/**
 * Пересчитывает начисления и доход по посещаемости для одной группы за месяц.
 */
async function syncGroupCharges({ tenantId, groupId, period, createdBy, forceLessonId = null }) {
  const bounds = monthBounds(period);
  if (!bounds) return { created: 0, updated: 0, total: 0 };

  const group = await Group.findOne({
    where: { id: groupId, tenantId },
    include: [
      { model: Course, as: 'course' },
      {
        model: Child,
        as: 'children',
        through: { attributes: [] },
        attributes: ['id', 'name', 'surname'],
      },
    ],
  });
  if (!group) return { created: 0, updated: 0, total: 0 };

  const children = group.children || [];
  if (children.length === 0) return { created: 0, updated: 0, total: 0 };

  const timezone = await getTenantTimezone(tenantId);
  const nowZoned = getZonedNow(timezone);
  const todayStr = nowZoned.date;
  const nowTime = String(nowZoned.time || '00:00').slice(0, 5);

  const lessons = await Lesson.findAll({
    where: {
      tenantId,
      groupId: group.id,
      date: { [Op.gte]: bounds.from, [Op.lte]: todayStr },
      is_cancelled: false,
    },
    attributes: ['id', 'date', 'endTime', 'priceSnapshot'],
  });

  const completedLessons = lessons.filter(
    (lesson) =>
      (forceLessonId && String(lesson.id) === String(forceLessonId)) ||
      lesson.date < todayStr ||
      (lesson.date === todayStr &&
        String(lesson.endTime || '').slice(0, 5) <= nowTime)
  );
  if (completedLessons.length === 0) {
    return { created: 0, updated: 0, total: 0 };
  }

  // Старые месячные начисления заменяем начислениями по занятиям.
  const legacyCharges = await FinanceCharge.findAll({
    where: {
      tenantId,
      groupId: group.id,
      period,
      lessonId: null,
      [Op.or]: [{ source: 'auto' }, { source: null }],
    },
  });
  for (const legacy of legacyCharges) {
    await removeAttendancePayment(tenantId, legacy.id);
    await legacy.destroy();
  }

  const lessonIds = completedLessons.map((lesson) => lesson.id);
  const childIds = children.map((child) => child.id);
  const attendances = await Attendance.findAll({
    where: {
      tenantId,
      lessonId: { [Op.in]: lessonIds },
      childId: { [Op.in]: childIds },
    },
    attributes: ['lessonId', 'childId', 'status'],
  });
  const statusByKey = new Map(
    attendances.map((row) => [
      row.lessonId + ':' + row.childId,
      row.status,
    ])
  );

  const manualPaymentsByChild = new Map();
  for (const child of children) {
    const count = await FinancePayment.count({
      where: {
        tenantId,
        childId: child.id,
        source: 'manual',
        occurredAt: { [Op.between]: [bounds.from, bounds.to] },
      },
    });
    manualPaymentsByChild.set(child.id, count);
  }

  let created = 0;
  let updated = 0;
  let total = 0;
  const fallbackPrice = group.course ? toMoney(group.course.price) : 0;

  for (const lesson of completedLessons) {
    const lessonPrice =
      lesson.priceSnapshot !== null && lesson.priceSnapshot !== undefined
        ? toMoney(lesson.priceSnapshot)
        : fallbackPrice;
    if (lessonPrice <= 0) continue;

    for (const child of children) {
      const status = statusByKey.get(lesson.id + ':' + child.id);
      let charge = await FinanceCharge.findOne({
        where: {
          tenantId,
          childId: child.id,
          groupId: group.id,
          lessonId: lesson.id,
          period,
        },
      });

      if (status !== 'present') {
        if (charge) {
          await removeAttendancePayment(tenantId, charge.id);
          await charge.destroy();
        }
        continue;
      }

      const amount = lessonPrice;
      const comment = 'Занятие ' + lesson.date;

      if (charge) {
        await charge.update({
          amount,
          comment,
          branchId: group.branchId || null,
          source: 'auto',
        });
        updated += 1;
      } else {
        charge = await FinanceCharge.create({
          tenantId,
          branchId: group.branchId || null,
          childId: child.id,
          groupId: group.id,
          lessonId: lesson.id,
          period,
          amount,
          source: 'auto',
          comment,
          createdBy,
        });
        created += 1;
      }

      if ((manualPaymentsByChild.get(child.id) || 0) > 0) {
        await removeAttendancePayment(tenantId, charge.id);
      } else {
        const childName =
          [child.surname, child.name].filter(Boolean).join(' ') || child.name;
        await syncAttendancePayment({
          tenantId,
          charge,
          childName,
          occurredAt: lesson.date,
          adminId: createdBy,
        });
      }

      total += amount;
    }
  }

  return { created, updated, total: toMoney(total) };
}

async function syncTeacherSalary({ tenantId, period, teacherId, createdBy }) {
  const bounds = monthBounds(period);
  if (!bounds) return { created: 0, updated: 0, skipped: 0, total: 0 };

  const teacher = await User.findOne({
    where: { id: teacherId, tenantId },
    attributes: ['id', 'name'],
  });
  if (!teacher) return { created: 0, updated: 0, skipped: 0, total: 0 };

  const groups = await Group.findAll({
    where: { tenantId, teacherId },
    attributes: ['id', 'branchId', 'courseId'],
  });
  if (groups.length === 0) {
    return { created: 0, updated: 0, skipped: 0, total: 0 };
  }

  const groupIds = groups.map((group) => group.id);
  const lessons = await Lesson.findAll({
    where: {
      tenantId,
      groupId: { [Op.in]: groupIds },
      date: { [Op.between]: [bounds.from, bounds.to] },
      is_cancelled: false,
    },
    attributes: ['id', 'date', 'priceSnapshot'],
    include: [
      {
        model: Group,
        as: 'group',
        attributes: ['id', 'branchId'],
        include: [
          { model: Course, as: 'course', attributes: ['id', 'price'] },
        ],
      },
      {
        model: Attendance,
        as: 'attendances',
        attributes: ['status'],
        required: false,
      },
    ],
  });

  const category = await getOrCreateCategory(tenantId, 'expense', 'Зарплата');

  // Удаляем старое месячное начисление зарплаты, но не трогаем
  // новые операции, привязанные к конкретному занятию (sourceId = lesson.id).
  const legacyRows = await FinanceTransaction.findAll({
    where: { tenantId, source: 'salary', period },
  });
  let skipped = 0;
  for (const row of legacyRows) {
    const isTeacherRow =
      String(row.sourceId || '') === String(teacherId) ||
      (!row.sourceId && String(row.comment || '').includes(teacher.name));
    if (isTeacherRow) {
      await row.destroy();
    }
  }

  let created = 0;
  let updated = 0;
  let total = 0;

  for (const lesson of lessons) {
    const present = (lesson.attendances || []).filter(
      (attendance) => attendance.status === 'present'
    ).length;
    const price =
      lesson.priceSnapshot !== null && lesson.priceSnapshot !== undefined
        ? toMoney(lesson.priceSnapshot)
        : lesson.group?.course
        ? toMoney(lesson.group.course.price)
        : 0;
    const amount = toMoney(present * price * 0.4);

    const existing = await FinanceTransaction.findOne({
      where: {
        tenantId,
        source: 'salary',
        sourceId: lesson.id,
        period,
      },
    });

    if (amount <= 0) {
      if (existing) await existing.destroy();
      continue;
    }

    const payload = {
      branchId: lesson.group?.branchId || null,
      amount,
      occurredAt: lesson.date,
      comment: 'Зарплата за занятие ' + lesson.date + ': ' + teacher.name,
    };

    if (existing) {
      await existing.update(payload);
      updated += 1;
    } else {
      await FinanceTransaction.create({
        tenantId,
        type: 'expense',
        categoryId: category.id,
        method: 'other',
        source: 'salary',
        sourceId: lesson.id,
        period,
        createdBy,
        ...payload,
      });
      created += 1;
    }
    total += amount;
  }

  return { created, updated, skipped, total: toMoney(total) };
}

async function syncAfterAttendance({ tenantId, lessonId, createdBy }) {
  const lesson = await Lesson.findOne({
    where: { id: lessonId, tenantId },
    attributes: ['id', 'groupId', 'date'],
  });
  if (!lesson) return null;

  const period = String(lesson.date).slice(0, 7);
  const group = await Group.findOne({
    where: { id: lesson.groupId, tenantId },
    attributes: ['id', 'teacherId', 'branchId'],
  });
  if (!group) return null;

  const charges = await syncGroupCharges({
    tenantId,
    groupId: group.id,
    period,
    createdBy,
    forceLessonId: lesson.id,
  });
  const salary = await syncTeacherSalary({
    tenantId,
    period,
    teacherId: group.teacherId,
    createdBy,
  });

  return { period, charges, salary };
}

async function rebuildPeriodFinance(period) {
  const { Tenant, Group, User } = require('../models');
  const tenants = await Tenant.findAll({ attributes: ['id', 'name'] });
  let groupsProcessed = 0;
  let teachersProcessed = 0;

  for (const tenant of tenants) {
    const groups = await Group.findAll({
      where: { tenantId: tenant.id },
      attributes: ['id'],
    });
    const teachers = await User.findAll({
      where: { tenantId: tenant.id, role: 'teacher' },
      attributes: ['id'],
    });

    for (const group of groups) {
      await syncGroupCharges({
        tenantId: tenant.id,
        groupId: group.id,
        period,
        createdBy: null,
      });
      groupsProcessed += 1;
    }
    for (const teacher of teachers) {
      await syncTeacherSalary({
        tenantId: tenant.id,
        period,
        teacherId: teacher.id,
        createdBy: null,
      });
      teachersProcessed += 1;
    }
  }

  return { period, groupsProcessed, teachersProcessed };
}

async function rebuildCurrentMonthFinance() {
  const { Tenant } = require('../models');
  const { getTenantTimezone, getZonedNow } = require('../utils/timezone');
  const tenants = await Tenant.findAll({ attributes: ['id'] });
  const periods = new Set();

  for (const tenant of tenants) {
    const timezone = await getTenantTimezone(tenant.id);
    periods.add(getZonedNow(timezone).date.slice(0, 7));
  }

  const results = [];
  for (const period of periods) {
    results.push(await rebuildPeriodFinance(period));
  }
  return results;
}

module.exports = {
  syncAfterAttendance,
  rebuildPeriodFinance,
  rebuildCurrentMonthFinance,
  syncGroupCharges,
  syncTeacherSalary,
};
