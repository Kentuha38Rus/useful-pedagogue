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

  const price = group.course ? toMoney(group.course.price) : 0;
  const children = group.children || [];
  if (price <= 0 || children.length === 0) {
    return { created: 0, updated: 0, total: 0 };
  }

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
    attributes: ['id', 'date', 'endTime'],
  });

  const completedLessons = lessons.filter(
    (lesson) =>
      (forceLessonId && String(lesson.id) === String(forceLessonId)) ||
      lesson.date < todayStr ||
      (lesson.date === todayStr &&
        String(lesson.endTime || '').slice(0, 5) <= nowTime)
  );

  const totalLessons = completedLessons.length;
  const lessonIds = completedLessons.map((lesson) => lesson.id);
  const childIds = children.map((child) => child.id);

  const attendances = lessonIds.length
    ? await Attendance.findAll({
        where: {
          tenantId,
          lessonId: { [Op.in]: lessonIds },
          childId: { [Op.in]: childIds },
        },
        attributes: ['lessonId', 'childId', 'status'],
      })
    : [];

  const attendedByChild = new Map();
  for (const row of attendances) {
    if (row.status !== 'present') continue;
    attendedByChild.set(
      row.childId,
      (attendedByChild.get(row.childId) || 0) + 1
    );
  }

  let created = 0;
  let updated = 0;
  let total = 0;
  const paymentDate = bounds.to <= todayStr ? bounds.to : todayStr;

  for (const child of children) {
    const attended = attendedByChild.get(child.id) || 0;
    const amount =
      totalLessons > 0
        ? toMoney((price * attended) / totalLessons)
        : 0;
    const comment =
      totalLessons > 0
        ? `Посещено ${attended} из ${totalLessons} занятий`
        : 'Проведённых занятий за месяц нет';

    let charge = await FinanceCharge.findOne({
      where: {
        tenantId,
        childId: child.id,
        groupId: group.id,
        period,
        [Op.or]: [{ source: 'auto' }, { source: null }],
      },
    });

    if (charge) {
      await charge.update({
        amount,
        comment,
        branchId: group.branchId || null,
        source: 'auto',
      });
      updated += 1;
    } else if (amount > 0) {
      charge = await FinanceCharge.create({
        tenantId,
        branchId: group.branchId || null,
        childId: child.id,
        groupId: group.id,
        period,
        amount,
        source: 'auto',
        comment,
        createdBy,
      });
      created += 1;
    }

    if (charge) {
      const manualCount = await FinancePayment.count({
        where: {
          tenantId,
          childId: child.id,
          source: 'manual',
          occurredAt: { [Op.between]: [bounds.from, bounds.to] },
        },
      });

      if (manualCount > 0) {
        await removeAttendancePayment(tenantId, charge.id);
      } else {
        const childName =
          [child.surname, child.name].filter(Boolean).join(' ') || child.name;
        await syncAttendancePayment({
          tenantId,
          charge,
          childName,
          occurredAt: paymentDate,
          adminId: createdBy,
        });
      }
    }

    total += amount;
  }

  return { created, updated, total: toMoney(total) };
}

/**
 * Пересчитывает зарплату одного преподавателя за месяц.
 */
async function syncTeacherSalary({ tenantId, period, teacherId, createdBy }) {
  const bounds = monthBounds(period);
  if (!bounds) return { created: 0, updated: 0, skipped: 0, total: 0 };

  const timezone = await getTenantTimezone(tenantId);
  const salaryDate = getZonedNow(timezone).date;

  const report = await computeSalaryReport(
    tenantId,
    bounds.from,
    bounds.to
  );
  const teacher = (report.teachers || []).find(
    (item) => String(item.teacherId) === String(teacherId)
  );
  if (!teacher) return { created: 0, updated: 0, skipped: 0, total: 0 };

  const totalAmount = toMoney(teacher.salary);
  if (totalAmount <= 0) {
    return { created: 0, updated: 0, skipped: 0, total: 0 };
  }

  let allocations = (teacher.branches || [])
    .map((branch) => ({
      branchId: branch.branchId || null,
      branchName: branch.branchName || null,
      amount: toMoney(branch.salary),
    }))
    .filter((branch) => branch.amount > 0);

  if (allocations.length === 0) {
    allocations = [{ branchId: null, branchName: null, amount: totalAmount }];
  }

  const category = await getOrCreateCategory(tenantId, 'expense', 'Зарплата');
  let created = 0;
  let updated = 0;
  let skipped = 0;
  let total = 0;

  const existingRows = (
    await FinanceTransaction.findAll({
      where: { tenantId, source: 'salary', period },
    })
  ).filter(
    (row) =>
      String(row.sourceId || '') === String(teacher.teacherId) ||
      (!row.sourceId && String(row.comment || '').includes(teacher.teacherName))
  );

  const pending = allocations.slice();

  for (const existing of existingRows) {
    if (existing.branchId) {
      const index = pending.findIndex(
        (branch) => branch.branchId === existing.branchId
      );
      if (index >= 0) {
        const amountChanged =
          Math.abs(pending[index].amount - toMoney(existing.amount)) >= 1;
        const dateChanged =
          String(existing.occurredAt).slice(0, 10) !== salaryDate;
        if (amountChanged || dateChanged) {
          existing.amount = pending[index].amount;
          existing.occurredAt = salaryDate;
          existing.sourceId = teacher.teacherId;
          await existing.save();
          updated += 1;
        } else {
          skipped += 1;
        }
        pending.splice(index, 1);
      } else {
        skipped += 1;
      }
    } else {
      const index = pending.findIndex(
        (branch) =>
          branch.branchId &&
          Math.abs(branch.amount - toMoney(existing.amount)) < 1
      );
      if (index >= 0) {
        existing.branchId = pending[index].branchId;
        existing.sourceId = teacher.teacherId;
        existing.occurredAt = salaryDate;
        await existing.save();
        updated += 1;
        pending.splice(index, 1);
      } else {
        skipped += 1;
      }
    }
  }

  for (const branch of pending) {
    await FinanceTransaction.create({
      tenantId,
      branchId: branch.branchId,
      type: 'expense',
      categoryId: category.id,
      amount: branch.amount,
      occurredAt: salaryDate,
      method: 'other',
      comment: `Зарплата: ${teacher.teacherName} за ${period}${
        branch.branchName ? ` (${branch.branchName})` : ''
      }`,
      source: 'salary',
      sourceId: teacher.teacherId,
      period,
      createdBy,
    });
    created += 1;
    total += branch.amount;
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

module.exports = {
  syncAfterAttendance,
  syncGroupCharges,
  syncTeacherSalary,
};
