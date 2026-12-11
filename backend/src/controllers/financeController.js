const { Op } = require('sequelize');
const {
  FinanceCategory,
  FinanceTransaction,
  FinanceCharge,
  FinancePayment,
  Branch,
  Child,
  ChildGroup,
  Group,
  Course,
  Lesson,
  Attendance,
  User,
} = require('../models');
const { requireTenant } = require('../utils/helpers');
const { getTenantTimezone, getZonedNow } = require('../utils/timezone');
const { getOrCreateCategory, monthBounds, MONTH_RE } = require('../services/financeService');
const { computeSalaryReport } = require('../services/salaryService');
const { getFinanceAnalytics } = require('../services/financeAnalyticsService');
const { rebuildPeriodFinance } = require('../services/financeAutomationService');
const ExcelJS = require('exceljs');

const toNumber = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const toMoney = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};

const dateOnly = (value) => String(value || '').slice(0, 10);

const METHOD_LABELS = {
  cash: 'наличные',
  card: 'карта',
  transfer: 'перевод',
  other: 'другое',
};

async function currentMonth(tenantId) {
  const timezone = await getTenantTimezone(tenantId);
  return getZonedNow(timezone).date.slice(0, 7);
}

/**
 * Автоплатёж по посещаемости: посещённые занятия считаются оплаченными.
 * Ручные оплаты (source='manual') имеют приоритет — тогда автоплатёж не создаём.
 */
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

  const category = await getOrCreateCategory(tenantId, 'income', 'Оплата занятий');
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

async function resolveRange(tenantId, query) {
  const from = query.from ? dateOnly(query.from) : null;
  const to = query.to ? dateOnly(query.to) : null;
  if (from && to) return { from, to };

  const month = await currentMonth(tenantId);
  const bounds = monthBounds(month);
  return { from: bounds.from, to: bounds.to };
}

const transactionInclude = [
  { model: FinanceCategory, as: 'category', attributes: ['id', 'name', 'type'] },
  { model: Branch, as: 'branch', attributes: ['id', 'name'] },
  { model: User, as: 'author', attributes: ['id', 'name'] },
];

// =================== Категории ===================

exports.getCategories = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const categories = await FinanceCategory.findAll({
      where: { tenantId: tid },
      order: [['type', 'ASC'], ['sortOrder', 'ASC'], ['name', 'ASC']],
    });
    res.json(categories);
  } catch (error) {
    next(error);
  }
};

exports.createCategory = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const type = req.body?.type === 'expense' ? 'expense' : 'income';
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ message: 'Укажите название категории' });

    const existing = await FinanceCategory.findOne({
      where: { tenantId: tid, type, name: { [Op.iLike]: name } },
    });
    if (existing) {
      return res.status(409).json({ message: 'Категория с таким названием уже есть' });
    }

    const category = await FinanceCategory.create({
      tenantId: tid,
      type,
      name,
      sortOrder: toNumber(req.body?.sortOrder, 0),
    });
    res.status(201).json(category);
  } catch (error) {
    next(error);
  }
};

exports.updateCategory = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const category = await FinanceCategory.findOne({
      where: { id: req.params.id, tenantId: tid },
    });
    if (!category) return res.status(404).json({ message: 'Категория не найдена' });

    const { name, sortOrder, isActive } = req.body || {};
    if (name !== undefined) {
      const nextName = String(name || '').trim();
      if (!nextName) return res.status(400).json({ message: 'Укажите название категории' });
      const conflict = await FinanceCategory.findOne({
        where: {
          tenantId: tid,
          type: category.type,
          name: { [Op.iLike]: nextName },
          id: { [Op.ne]: category.id },
        },
      });
      if (conflict) {
        return res.status(409).json({ message: 'Категория с таким названием уже есть' });
      }
      category.name = nextName;
    }
    if (sortOrder !== undefined) category.sortOrder = toNumber(sortOrder, 0);
    if (isActive !== undefined) category.isActive = Boolean(isActive);
    await category.save();
    res.json(category);
  } catch (error) {
    next(error);
  }
};

exports.deleteCategory = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const category = await FinanceCategory.findOne({
      where: { id: req.params.id, tenantId: tid },
    });
    if (!category) return res.status(404).json({ message: 'Категория не найдена' });

    const used = await FinanceTransaction.count({
      where: { tenantId: tid, categoryId: category.id },
    });
    if (used > 0) {
      return res.status(409).json({
        message: `Категория используется в ${used} операциях — удалить нельзя`,
      });
    }

    await category.destroy();
    res.json({ success: true, id: category.id });
  } catch (error) {
    next(error);
  }
};

// =================== Операции ===================

exports.getTransactions = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const { branchId, type, categoryId, search, limit = 300 } = req.query;
    const { from, to } = await resolveRange(tid, req.query);

    const where = { tenantId: tid, occurredAt: { [Op.between]: [from, to] } };
    if (branchId) where.branchId = branchId;
    if (type) where.type = type;
    if (categoryId) where.categoryId = categoryId;
    if (search) where.comment = { [Op.iLike]: `%${String(search).trim()}%` };

    const transactions = await FinanceTransaction.findAll({
      where,
      include: transactionInclude,
      order: [['occurredAt', 'DESC'], ['createdAt', 'DESC']],
      limit: Math.min(toNumber(limit, 300), 1000),
    });

    res.json(transactions.map((tx) => ({ ...tx.toJSON(), amount: toMoney(tx.amount) })));
  } catch (error) {
    next(error);
  }
};

async function validateTransactionBody(tid, body) {
  const type = body.type === 'expense' ? 'expense' : 'income';
  const amount = toMoney(body.amount);
  const occurredAt = dateOnly(body.occurredAt);

  if (!occurredAt) return { error: 'Укажите дату операции' };
  if (amount <= 0) return { error: 'Сумма должна быть больше нуля' };

  let branchId = body.branchId || null;
  if (branchId) {
    const branch = await Branch.findOne({ where: { id: branchId, tenantId: tid } });
    if (!branch) return { error: 'Филиал не найден' };
  } else {
    branchId = null;
  }

  let categoryId = body.categoryId || null;
  if (categoryId) {
    const category = await FinanceCategory.findOne({
      where: { id: categoryId, tenantId: tid, type },
    });
    if (!category) return { error: 'Категория не найдена или не соответствует типу' };
  }

  const method = ['cash', 'card', 'transfer', 'other'].includes(body.method)
    ? body.method
    : 'other';

  return {
    type,
    amount,
    occurredAt,
    branchId,
    categoryId,
    method,
    comment: body.comment ? String(body.comment).trim() : null,
  };
}

exports.createTransaction = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const parsed = await validateTransactionBody(tid, req.body || {});
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    const transaction = await FinanceTransaction.create({
      tenantId: tid,
      ...parsed,
      source: 'manual',
      period: parsed.occurredAt.slice(0, 7),
      createdBy: req.user.id,
    });

    const created = await FinanceTransaction.findByPk(transaction.id, {
      include: transactionInclude,
    });
    res.status(201).json({ ...created.toJSON(), amount: toMoney(created.amount) });
  } catch (error) {
    next(error);
  }
};

exports.updateTransaction = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const transaction = await FinanceTransaction.findOne({
      where: { id: req.params.id, tenantId: tid },
    });
    if (!transaction) return res.status(404).json({ message: 'Операция не найдена' });

    const parsed = await validateTransactionBody(tid, {
      ...transaction.toJSON(),
      ...req.body,
    });
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    await transaction.update({
      ...parsed,
      period: parsed.occurredAt.slice(0, 7),
    });

    const updated = await FinanceTransaction.findByPk(transaction.id, {
      include: transactionInclude,
    });
    res.json({ ...updated.toJSON(), amount: toMoney(updated.amount) });
  } catch (error) {
    next(error);
  }
};

exports.deleteTransaction = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const transaction = await FinanceTransaction.findOne({
      where: { id: req.params.id, tenantId: tid },
    });
    if (!transaction) return res.status(404).json({ message: 'Операция не найдена' });

    if (transaction.source === 'payment') {
      return res.status(409).json({
        message: 'Это доход от оплаты. Удалите саму оплату в разделе «Оплаты родителей».',
      });
    }

    await transaction.destroy();
    res.json({ success: true, id: transaction.id });
  } catch (error) {
    next(error);
  }
};

// =================== Сводка и аналитика ===================

exports.getSummary = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const { branchId } = req.query;
    const { from, to } = await resolveRange(tid, req.query);

    const where = { tenantId: tid, occurredAt: { [Op.between]: [from, to] } };
    if (branchId) where.branchId = branchId;

    const transactions = await FinanceTransaction.findAll({
      where,
      include: [
        { model: FinanceCategory, as: 'category', attributes: ['id', 'name', 'type'] },
        { model: Branch, as: 'branch', attributes: ['id', 'name'] },
      ],
      order: [['occurredAt', 'ASC']],
    });

    const branches = await Branch.findAll({
      where: { tenantId: tid },
      attributes: ['id', 'name'],
    });
    const branchNames = new Map(branches.map((branch) => [branch.id, branch.name]));

    let income = 0;
    let expense = 0;
    const monthly = new Map();
    const daily = new Map();
    const byCategory = { income: new Map(), expense: new Map() };
    const byBranch = new Map();

    for (const tx of transactions) {
      const amount = toMoney(tx.amount);
      const month = String(tx.occurredAt).slice(0, 7);

      if (tx.type === 'income') income += amount;
      else expense += amount;

      if (!monthly.has(month)) {
        monthly.set(month, { month, income: 0, expense: 0 });
      }
      const monthRow = monthly.get(month);
      if (tx.type === 'income') monthRow.income += amount;
      else monthRow.expense += amount;

      const dayKey = String(tx.occurredAt).slice(0, 10);
      if (!daily.has(dayKey)) {
        daily.set(dayKey, { date: dayKey, income: 0, expense: 0 });
      }
      const dayRow = daily.get(dayKey);
      if (tx.type === 'income') dayRow.income += amount;
      else dayRow.expense += amount;

      const categoryKey = tx.categoryId || 'none';
      const categoryMap = byCategory[tx.type];
      if (!categoryMap.has(categoryKey)) {
        categoryMap.set(categoryKey, {
          categoryId: tx.categoryId,
          name: tx.category ? tx.category.name : 'Без категории',
          amount: 0,
        });
      }
      categoryMap.get(categoryKey).amount += amount;

      const branchKey = tx.branchId || 'none';
      if (!byBranch.has(branchKey)) {
        byBranch.set(branchKey, {
          branchId: tx.branchId,
          branchName: tx.branchId
            ? branchNames.get(tx.branchId) || 'Филиал'
            : 'Без филиала',
          income: 0,
          expense: 0,
        });
      }
      const branchRow = byBranch.get(branchKey);
      if (tx.type === 'income') branchRow.income += amount;
      else branchRow.expense += amount;
    }

    const sortDesc = (a, b) => b.amount - a.amount;

    res.json({
      period: { from, to },
      totals: {
        income: toMoney(income),
        expense: toMoney(expense),
        profit: toMoney(income - expense),
        operations: transactions.length,
      },
      monthly: Array.from(monthly.values())
        .sort((a, b) => a.month.localeCompare(b.month))
        .map((row) => ({
          ...row,
          income: toMoney(row.income),
          expense: toMoney(row.expense),
          profit: toMoney(row.income - row.expense),
        })),
      byCategory: {
        income: Array.from(byCategory.income.values()).sort(sortDesc),
        expense: Array.from(byCategory.expense.values()).sort(sortDesc),
      },
      daily: Array.from(daily.values())
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((row) => ({
          ...row,
          income: toMoney(row.income),
          expense: toMoney(row.expense),
          profit: toMoney(row.income - row.expense),
        })),
      byBranch: Array.from(byBranch.values())
        .map((row) => ({
          ...row,
          income: toMoney(row.income),
          expense: toMoney(row.expense),
          profit: toMoney(row.income - row.expense),
        }))
        .sort((a, b) => b.profit - a.profit),
    });
  } catch (error) {
    next(error);
  }
};

exports.getAnalytics = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const { from, to } = await resolveRange(tid, req.query);
    const analytics = await getFinanceAnalytics({
      tenantId: tid,
      from,
      to,
      branchId: req.query.branchId || null,
      courseId: req.query.courseId || null,
      childId: req.query.childId || null,
    });
    res.json(analytics);
  } catch (error) {
    next(error);
  }
};

exports.exportAnalytics = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const { from, to } = await resolveRange(tid, req.query);
    const data = await getFinanceAnalytics({
      tenantId: tid,
      from,
      to,
      branchId: req.query.branchId || null,
      courseId: req.query.courseId || null,
      childId: req.query.childId || null,
    });

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Juurnal';
    workbook.created = new Date();

    const styleHeader = (row) => {
      row.font = { bold: true, color: { argb: 'FFA9C9EA' } };
      row.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF3F4A56' },
      };
      row.alignment = { vertical: 'middle' };
    };
    const addSheet = (name, columns, rows) => {
      const sheet = workbook.addWorksheet(name);
      sheet.columns = columns;
      if (rows.length) {
        styleHeader(sheet.addRow(columns.map((column) => column.header)));
        rows.forEach((row) => sheet.addRow(row));
      }
      sheet.views = [{ state: 'frozen', ySplit: 1 }];
      return sheet;
    };

    const summarySheet = workbook.addWorksheet('Сводка');
    summarySheet.columns = [{ width: 34 }, { width: 20 }];
    summarySheet.addRow(['Период', `${from} — ${to}`]);
    summarySheet.addRow(['Доходы', data.totals.income]);
    summarySheet.addRow(['Расходы', data.totals.expense]);
    summarySheet.addRow(['Прибыль', data.totals.profit]);
    summarySheet.addRow(['Начислено детям', data.totals.charged]);
    summarySheet.addRow(['Оплачено родителями', data.totals.paid]);
    summarySheet.addRow(['Долг родителей', data.totals.debt]);
    summarySheet.addRow(['Процент сбора, %', data.totals.collectionRate]);
    summarySheet.addRow(['Занятий', data.totals.lessons]);
    summarySheet.addRow(['Детей', data.totals.children]);
    summarySheet.addRow(['Средний доход с занятия', data.totals.averageLessonIncome]);
    summarySheet.addRow(['Средний доход с ребёнка', data.totals.averageChildIncome]);
    summarySheet.addRow(['Не распределено оплат', data.totals.unallocatedPayments]);
    summarySheet.getColumn(1).font = { bold: true };

    addSheet(
      'Дети',
      [
        { header: 'Ребёнок', key: 'childName', width: 32 },
        { header: 'Курсов', key: 'courses', width: 10 },
        { header: 'Занятий', key: 'lessons', width: 10 },
        { header: 'Начислено', key: 'charged', width: 14 },
        { header: 'Оплачено', key: 'paid', width: 14 },
        { header: 'Долг', key: 'debt', width: 14 },
        { header: 'Не распределено', key: 'unallocated', width: 16 },
      ],
      data.byChild
    );

    addSheet(
      'Курсы',
      [
        { header: 'Курс', key: 'courseName', width: 34 },
        { header: 'Детей', key: 'children', width: 10 },
        { header: 'Занятий', key: 'lessons', width: 10 },
        { header: 'Начислено', key: 'charged', width: 14 },
        { header: 'Оплачено', key: 'paid', width: 14 },
        { header: 'Долг', key: 'debt', width: 14 },
      ],
      data.byCourse
    );

    addSheet(
      'Занятия и оплаты',
      [
        { header: 'Дата', key: 'date', width: 12 },
        { header: 'Время', key: 'startTime', width: 8 },
        { header: 'Ребёнок', key: 'childName', width: 30 },
        { header: 'Курс', key: 'courseName', width: 28 },
        { header: 'Группа', key: 'groupName', width: 24 },
        { header: 'Посещение', key: 'attendanceLabel', width: 16 },
        { header: 'Начислено', key: 'charged', width: 14 },
        { header: 'Оплачено', key: 'paid', width: 14 },
        { header: 'Долг', key: 'debt', width: 14 },
        { header: 'Комментарий', key: 'chargeComment', width: 34 },
      ],
      data.details
    );

    addSheet(
      'Операции',
      [
        { header: 'Дата', key: 'date', width: 12 },
        { header: 'Тип', key: 'type', width: 10 },
        { header: 'Статья', key: 'categoryName', width: 24 },
        { header: 'Сумма', key: 'amount', width: 14 },
        { header: 'Источник', key: 'sourceLabel', width: 20 },
        { header: 'Ребёнок', key: 'childName', width: 30 },
        { header: 'Курс', key: 'courseName', width: 28 },
        { header: 'Филиал', key: 'branchName', width: 20 },
        { header: 'Комментарий', key: 'comment', width: 40 },
      ],
      data.operations
    );

    addSheet(
      'Расходы',
      [
        { header: 'Статья расхода', key: 'name', width: 34 },
        { header: 'Сумма', key: 'amount', width: 16 },
      ],
      data.byCategory.expense
    );

    addSheet(
      'Источники расходов',
      [
        { header: 'Источник', key: 'label', width: 30 },
        { header: 'Сумма', key: 'amount', width: 16 },
      ],
      data.bySource
    );

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="finance-analytics.xlsx"'
    );
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    next(error);
  }
};

exports.getDayOverview = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const date = dateOnly(req.query.date);
    if (!date) return res.status(400).json({ message: 'Укажите дату' });
    const { branchId } = req.query;

    const txWhere = { tenantId: tid, occurredAt: date };
    if (branchId) txWhere.branchId = branchId;

    const transactions = await FinanceTransaction.findAll({
      where: txWhere,
      include: [
        { model: FinanceCategory, as: 'category', attributes: ['id', 'name', 'type'] },
        { model: Branch, as: 'branch', attributes: ['id', 'name'] },
        { model: User, as: 'author', attributes: ['id', 'name'] },
      ],
      order: [['createdAt', 'ASC']],
    });

    const groupWhere = { tenantId: tid };
    if (branchId) groupWhere.branchId = branchId;

    const lessons = await Lesson.findAll({
      where: { tenantId: tid, date },
      include: [
        {
          model: Group,
          as: 'group',
          where: groupWhere,
          required: true,
          include: [
            { model: Course, as: 'course', attributes: ['id', 'name', 'price'] },
            { model: Branch, as: 'branch', attributes: ['id', 'name'] },
            { model: User, as: 'teacher', attributes: ['id', 'name'] },
          ],
        },
        {
          model: Attendance,
          as: 'attendances',
          include: [{ model: Child, as: 'child', attributes: ['id', 'name', 'surname'] }],
        },
      ],
      order: [['startTime', 'ASC']],
    });

    const lessonRows = lessons.map((lesson) => {
      const attendances = lesson.attendances || [];
      const present = attendances.filter((a) => a.status === 'present');
      const absent = attendances.filter((a) => a.status === 'absent');
      const price = toMoney(
        lesson.priceSnapshot !== null && lesson.priceSnapshot !== undefined
          ? lesson.priceSnapshot
          : lesson.group?.course?.price
      );
      const revenue = toMoney(present.length * price);
      return {
        id: lesson.id,
        date: lesson.date,
        startTime: lesson.startTime,
        endTime: lesson.endTime,
        topic: lesson.topic,
        isCancelled: Boolean(lesson.is_cancelled),
        groupId: lesson.group?.id,
        groupName: lesson.group?.name || 'Без группы',
        courseName: lesson.group?.course?.name || 'Курс не указан',
        branchName: lesson.group?.branch?.name || 'Без филиала',
        teacherName: lesson.group?.teacher?.name || '—',
        price,
        revenue,
        presentCount: present.length,
        absentCount: absent.length,
        students: attendances.map((attendance) => ({
          id: attendance.child?.id,
          name: [attendance.child?.surname, attendance.child?.name]
            .filter(Boolean)
            .join(' ') || 'Ребёнок',
          status: attendance.status,
        })),
      };
    });

    const income = toMoney(
      transactions.filter((tx) => tx.type === 'income').reduce((sum, tx) => sum + toMoney(tx.amount), 0)
    );
    const expense = toMoney(
      transactions.filter((tx) => tx.type === 'expense').reduce((sum, tx) => sum + toMoney(tx.amount), 0)
    );

    res.json({
      date,
      totals: { income, expense, profit: toMoney(income - expense) },
      transactions: transactions.map((tx) => ({
        id: tx.id,
        type: tx.type,
        amount: toMoney(tx.amount),
        categoryName: tx.category?.name || 'Без категории',
        branchName: tx.branch?.name || 'Без филиала',
        comment: tx.comment || null,
        authorName: tx.author?.name || null,
      })),
      lessons: lessonRows,
    });
  } catch (error) {
    next(error);
  }
};

// =================== Начисления и оплаты родителей ===================
exports.getDebts = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const period = MONTH_RE.test(String(req.query.period || ''))
      ? String(req.query.period)
      : await currentMonth(tid);
    const bounds = monthBounds(period);
    const { branchId } = req.query;

    const chargeWhere = { tenantId: tid, period };
    if (branchId) chargeWhere.branchId = branchId;

    const charges = await FinanceCharge.findAll({
      where: chargeWhere,
      include: [
        { model: Child, as: 'child', attributes: ['id', 'name', 'surname'] },
        { model: Group, as: 'group', attributes: ['id', 'name'] },
        { model: Branch, as: 'branch', attributes: ['id', 'name'] },
      ],
    });

    const paymentWhere = {
      tenantId: tid,
      occurredAt: { [Op.between]: [bounds.from, bounds.to] },
    };
    if (branchId) paymentWhere.branchId = branchId;

    const payments = await FinancePayment.findAll({
      where: paymentWhere,
      include: [{ model: Child, as: 'child', attributes: ['id', 'name', 'surname'] }],
    });

    // Все дети центра — чтобы календарь можно было открыть даже без начислений
    const allChildren = await Child.findAll({
      where: { tenantId: tid },
      attributes: ['id', 'name', 'surname'],
      include: [
        {
          model: Group,
          as: 'groups',
          through: { attributes: [] },
          attributes: ['id', 'name'],
          required: false,
        },
      ],
      order: [
        ['surname', 'ASC'],
        ['name', 'ASC'],
      ],
    });

    const map = new Map();

    const ensureRow = (childId, childName, branchName) => {
      if (!map.has(childId)) {
        map.set(childId, {
          childId,
          childName: childName || 'Ребёнок',
          branchName: branchName || null,
          charged: 0,
          paid: 0,
        });
      }
      return map.get(childId);
    };

    for (const charge of charges) {
      const childName = charge.child
        ? [charge.child.surname, charge.child.name].filter(Boolean).join(' ')
        : 'Ребёнок';
      const row = ensureRow(charge.childId, childName, charge.branch?.name);
      row.charged += toMoney(charge.amount);
    }

    for (const payment of payments) {
      const childName = payment.child
        ? [payment.child.surname, payment.child.name].filter(Boolean).join(' ')
        : 'Ребёнок';
      const row = map.get(payment.childId);
      if (row) row.paid += toMoney(payment.amount);
      else {
        map.set(payment.childId, {
          childId: payment.childId,
          childName,
          branchName: null,
          charged: 0,
          paid: toMoney(payment.amount),
        });
      }
    }

    const items = Array.from(map.values()).map((row) => ({
      ...row,
      charged: toMoney(row.charged),
      paid: toMoney(row.paid),
      debt: toMoney(row.charged - row.paid),
    }));

    res.json({
      period,
      from: bounds.from,
      to: bounds.to,
      totals: {
        charged: toMoney(items.reduce((sum, row) => sum + row.charged, 0)),
        paid: toMoney(items.reduce((sum, row) => sum + row.paid, 0)),
        debt: toMoney(items.reduce((sum, row) => sum + row.debt, 0)),
      },
      items: items.sort((a, b) => b.debt - a.debt || a.childName.localeCompare(b.childName)),
      children: allChildren.map((child) => ({
        id: child.id,
        name: [child.surname, child.name].filter(Boolean).join(' ') || child.name,
        groups: (child.groups || []).map((group) => ({
          id: group.id,
          name: group.name,
        })),
      })),
    });
  } catch (error) {
    next(error);
  }
};

exports.generateCharges = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const period = String(req.body?.period || '');
    if (!MONTH_RE.test(period)) {
      return res.status(400).json({ message: 'Укажите месяц в формате ГГГГ-ММ' });
    }
    const bounds = monthBounds(period);
    const { branchId } = req.body || {};
    const timezone = await getTenantTimezone(tid);
    const nowZoned = getZonedNow(timezone);
    const todayStr = nowZoned.date;
    const nowTime = String(nowZoned.time || '00:00').slice(0, 5);

    const groupWhere = { tenantId: tid };
    if (branchId) groupWhere.branchId = branchId;

    const groups = await Group.findAll({
      where: groupWhere,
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

    let created = 0;
    let updated = 0;
    let total = 0;
    const manualPaymentsByChild = new Map();
    const paymentDate = bounds.to <= todayStr ? bounds.to : todayStr;

    for (const group of groups) {
      const price = group.course ? toMoney(group.course.price) : 0;
      if (price <= 0) continue;

      const children = group.children || [];
      if (!children.length) continue;

      // Занятия месяца, которые уже прошли и не отменены
      const lessons = await Lesson.findAll({
        where: {
          tenantId: tid,
          groupId: group.id,
          date: { [Op.gte]: bounds.from, [Op.lte]: todayStr },
          is_cancelled: false,
        },
        attributes: ['id', 'date', 'endTime'],
      });

      // Считаем только уже закончившиеся занятия
      const completedLessons = lessons.filter(
        (lesson) =>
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
              tenantId: tid,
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

        // Ручные долги (source='manual') не трогаем
        let charge = await FinanceCharge.findOne({
          where: {
            tenantId: tid,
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
            tenantId: tid,
            branchId: group.branchId || null,
            childId: child.id,
            groupId: group.id,
            period,
            amount,
            source: 'auto',
            comment,
            createdBy: req.user.id,
          });
          created += 1;
        }

        if (charge) {
          if (!manualPaymentsByChild.has(child.id)) {
            const manualCount = await FinancePayment.count({
              where: {
                tenantId: tid,
                childId: child.id,
                source: 'manual',
                occurredAt: { [Op.between]: [bounds.from, bounds.to] },
              },
            });
            manualPaymentsByChild.set(child.id, manualCount);
          }

          if (manualPaymentsByChild.get(child.id) > 0) {
            // Ручная оплата уже внесена — автоплатёж не создаём
            await removeAttendancePayment(tid, charge.id);
          } else {
            const childName =
              [child.surname, child.name].filter(Boolean).join(' ') ||
              child.name;
            await syncAttendancePayment({
              tenantId: tid,
              charge,
              childName,
              occurredAt: paymentDate,
              adminId: req.user.id,
            });
          }
        }

        total += amount;
      }
    }

    res.json({
      success: true,
      period,
      from: bounds.from,
      to: bounds.to,
      created,
      updated,
      total: toMoney(total),
      message: `Пересчитано по посещаемости: обновлено ${updated}, создано ${created}, сумма ${toMoney(total)} ₽`,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Календарь посещаемости и оплат по одному ребёнку за месяц.
 */
exports.getChildCalendar = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const childId = req.params.childId;
    const period = MONTH_RE.test(String(req.query.period || ''))
      ? String(req.query.period)
      : await currentMonth(tid);
    const bounds = monthBounds(period);

    const child = await Child.findOne({
      where: { id: childId, tenantId: tid },
      attributes: ['id', 'name', 'surname', 'birthDate'],
    });
    if (!child) return res.status(404).json({ message: 'Ребёнок не найден' });

    const links = await ChildGroup.findAll({
      where: { tenantId: tid, childId },
      attributes: ['groupId'],
    });
    const groupIds = links.map((link) => link.groupId);

    const groups = groupIds.length
      ? await Group.findAll({
          where: { tenantId: tid, id: { [Op.in]: groupIds } },
          attributes: ['id', 'name', 'branchId'],
          include: [
            { model: Course, as: 'course', attributes: ['id', 'name', 'price'] },
            { model: Branch, as: 'branch', attributes: ['id', 'name'] },
          ],
        })
      : [];

    const lessons = groupIds.length
      ? await Lesson.findAll({
          where: {
            tenantId: tid,
            groupId: { [Op.in]: groupIds },
            date: { [Op.between]: [bounds.from, bounds.to] },
          },
          attributes: ['id', 'date', 'startTime', 'endTime', 'is_cancelled'],
          include: [
            {
              model: Group,
              as: 'group',
              attributes: ['id', 'name'],
              include: [
                { model: Course, as: 'course', attributes: ['id', 'name'] },
                { model: Branch, as: 'branch', attributes: ['id', 'name'] },
              ],
            },
          ],
          order: [
            ['date', 'ASC'],
            ['startTime', 'ASC'],
          ],
        })
      : [];

    const lessonIds = lessons.map((lesson) => lesson.id);
    const attendance = lessonIds.length
      ? await Attendance.findAll({
          where: {
            tenantId: tid,
            childId,
            lessonId: { [Op.in]: lessonIds },
          },
          attributes: ['lessonId', 'status'],
        })
      : [];
    const statusByLesson = new Map(
      attendance.map((row) => [String(row.lessonId), row.status])
    );

    const charges = await FinanceCharge.findAll({
      where: { tenantId: tid, childId, period },
      include: [
        { model: Group, as: 'group', attributes: ['id', 'name'] },
        {
          model: Lesson,
          as: 'lesson',
          attributes: ['id', 'date', 'startTime', 'endTime'],
        },
      ],
      order: [['createdAt', 'ASC']],
    });

    const payments = await FinancePayment.findAll({
      where: {
        tenantId: tid,
        childId,
        occurredAt: { [Op.between]: [bounds.from, bounds.to] },
      },
      order: [['occurredAt', 'ASC']],
    });

    const charged = toMoney(
      charges.reduce((sum, charge) => sum + toMoney(charge.amount), 0)
    );
    const paid = toMoney(
      payments.reduce((sum, payment) => sum + toMoney(payment.amount), 0)
    );

    res.json({
      child,
      period,
      from: bounds.from,
      to: bounds.to,
      groups: groups.map((group) => ({
        id: group.id,
        name: group.name,
        branchName: group.branch ? group.branch.name : null,
        courseName: group.course ? group.course.name : null,
      })),
      lessons: lessons.map((lesson) => ({
        id: lesson.id,
        date: lesson.date,
        startTime: lesson.startTime,
        endTime: lesson.endTime,
        isCancelled: Boolean(lesson.is_cancelled),
        status: statusByLesson.get(String(lesson.id)) || null,
        groupName: lesson.group ? lesson.group.name : null,
        courseName:
          lesson.group && lesson.group.course
            ? lesson.group.course.name
            : null,
        branchName:
          lesson.group && lesson.group.branch
            ? lesson.group.branch.name
            : null,
      })),
      charges: charges.map((charge) => ({
        id: charge.id,
        source: charge.source,
        amount: toMoney(charge.amount),
        comment: charge.comment,
        groupId: charge.groupId,
        groupName: charge.group ? charge.group.name : null,
        lessonId: charge.lessonId,
        lessonDate: charge.lesson ? charge.lesson.date : null,
        lessonStartTime: charge.lesson ? charge.lesson.startTime : null,
      })),
      payments: payments.map((payment) => ({
        id: payment.id,
        occurredAt: payment.occurredAt,
        amount: toMoney(payment.amount),
        method: payment.method,
        comment: payment.comment,
      })),
      totals: {
        charged,
        paid,
        debt: toMoney(charged - paid),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Ручной долг по занятию (отсрочка, договорённость с родителем).
 */
exports.createManualDebt = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const { childId, lessonId, amount, comment } = req.body || {};

    if (!childId || !lessonId) {
      return res.status(400).json({ message: 'Выберите ребёнка и занятие' });
    }
    const debtAmount = toMoney(amount);
    if (debtAmount <= 0) {
      return res.status(400).json({ message: 'Сумма долга должна быть больше нуля' });
    }

    const child = await Child.findOne({ where: { id: childId, tenantId: tid } });
    if (!child) return res.status(404).json({ message: 'Ребёнок не найден' });

    const lesson = await Lesson.findOne({
      where: { id: lessonId, tenantId: tid },
      include: [{ model: Group, as: 'group', attributes: ['id', 'branchId'] }],
    });
    if (!lesson) return res.status(404).json({ message: 'Занятие не найдено' });

    const link = await ChildGroup.findOne({
      where: { tenantId: tid, childId, groupId: lesson.groupId },
    });
    if (!link) {
      return res.status(400).json({ message: 'Ребёнок не записан в эту группу' });
    }

    const attendance = await Attendance.findOne({
      where: { tenantId: tid, childId, lessonId },
    });
    if (!attendance || attendance.status !== 'present') {
      return res.status(400).json({
        message: 'Сначала преподаватель должен отметить посещение этого занятия',
      });
    }

    const existing = await FinanceCharge.findOne({
      where: { tenantId: tid, childId, lessonId, source: 'manual' },
    });
    if (existing) {
      return res.status(409).json({
        message: 'Долг по этому занятию уже назначен',
      });
    }

    const charge = await FinanceCharge.create({
      tenantId: tid,
      branchId: lesson.group ? lesson.group.branchId : null,
      childId,
      groupId: lesson.groupId,
      period: String(lesson.date).slice(0, 7),
      amount: debtAmount,
      source: 'manual',
      lessonId,
      comment: String(comment || '').trim() || 'Долг по договорённости',
      createdBy: req.user.id,
    });

    res.status(201).json(charge);
  } catch (error) {
    next(error);
  }
};

exports.deleteManualDebt = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const charge = await FinanceCharge.findOne({
      where: { id: req.params.id, tenantId: tid, source: 'manual' },
    });
    if (!charge) return res.status(404).json({ message: 'Ручной долг не найден' });

    const payments = await FinancePayment.count({
      where: { tenantId: tid, chargeId: charge.id },
    });
    if (payments > 0) {
      return res.status(409).json({
        message: 'По этому долгу уже есть оплаты — удалить нельзя',
      });
    }

    await charge.destroy();
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};

exports.getPayments = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const { branchId, childId, limit = 200 } = req.query;
    const { from, to } = await resolveRange(tid, req.query);

    const where = { tenantId: tid, occurredAt: { [Op.between]: [from, to] } };
    if (branchId) where.branchId = branchId;
    if (childId) where.childId = childId;

    const payments = await FinancePayment.findAll({
      where,
      include: [
        { model: Child, as: 'child', attributes: ['id', 'name', 'surname'] },
        { model: Branch, as: 'branch', attributes: ['id', 'name'] },
        { model: FinanceCharge, as: 'charge', attributes: ['id', 'period', 'amount'] },
      ],
      order: [['occurredAt', 'DESC']],
      limit: Math.min(toNumber(limit, 200), 500),
    });

    res.json(
      payments.map((payment) => ({ ...payment.toJSON(), amount: toMoney(payment.amount) }))
    );
  } catch (error) {
    next(error);
  }
};

exports.createPayment = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const { childId, amount, occurredAt, method, comment, chargeId } = req.body || {};

    const paymentAmount = toMoney(amount);
    const date = dateOnly(occurredAt);
    if (!childId) return res.status(400).json({ message: 'Выберите ребёнка' });
    if (paymentAmount <= 0) {
      return res.status(400).json({ message: 'Сумма должна быть больше нуля' });
    }
    if (!date) return res.status(400).json({ message: 'Укажите дату оплаты' });

    const child = await Child.findOne({
      where: { id: childId, tenantId: tid },
      include: [
        {
          model: Group,
          as: 'groups',
          through: { attributes: [] },
          attributes: ['id', 'branchId'],
        },
      ],
    });
    if (!child) return res.status(404).json({ message: 'Ребёнок не найден' });

    const branchId = child.groups && child.groups.length ? child.groups[0].branchId : null;
    const childName = [child.surname, child.name].filter(Boolean).join(' ') || child.name;

    const payment = await FinancePayment.create({
      tenantId: tid,
      branchId,
      childId: child.id,
      chargeId: chargeId || null,
      amount: paymentAmount,
      occurredAt: date,
      method: ['cash', 'card', 'transfer', 'other'].includes(method) ? method : 'other',
      source: 'manual',
      comment: comment ? String(comment).trim() : null,
      createdBy: req.user.id,
    });

    const category = await getOrCreateCategory(tid, 'income', 'Оплата занятий');
    const transaction = await FinanceTransaction.create({
      tenantId: tid,
      branchId,
      type: 'income',
      categoryId: category.id,
      amount: paymentAmount,
      occurredAt: date,
      method: payment.method,
      comment: `Оплата: ${childName}`,
      source: 'payment',
      sourceId: payment.id,
      period: date.slice(0, 7),
      createdBy: req.user.id,
    });

    await payment.update({ transactionId: transaction.id });

    res.status(201).json({
      payment,
      transaction,
    });
  } catch (error) {
    next(error);
  }
};

exports.deletePayment = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const payment = await FinancePayment.findOne({
      where: { id: req.params.id, tenantId: tid },
    });
    if (!payment) return res.status(404).json({ message: 'Оплата не найдена' });

    if (payment.transactionId) {
      await FinanceTransaction.destroy({
        where: { id: payment.transactionId, tenantId: tid },
      });
    }
    await payment.destroy();
    res.json({ success: true, id: payment.id });
  } catch (error) {
    next(error);
  }
};

// =================== Зарплата ===================

exports.generateSalary = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const period = String(req.body?.period || '');
    if (!MONTH_RE.test(period)) {
      return res.status(400).json({ message: 'Укажите месяц в формате ГГГГ-ММ' });
    }
    const bounds = monthBounds(period);
    const report = await computeSalaryReport(tid, bounds.from, bounds.to);

    const requestedBranchId = req.body?.branchId || null;
    if (requestedBranchId) {
      const branch = await Branch.findOne({
        where: { id: requestedBranchId, tenantId: tid },
      });
      if (!branch) {
        return res.status(400).json({ message: 'Филиал не найден' });
      }
    }

    const category = await getOrCreateCategory(tid, 'expense', 'Зарплата');
    let created = 0;
    let skipped = 0;
    let updated = 0;
    let total = 0;

    for (const teacher of report.teachers) {
      const totalAmount = toMoney(teacher.salary);
      if (totalAmount <= 0) continue;

      let allocations = (teacher.branches || [])
        .map((branch) => ({
          branchId: branch.branchId || null,
          branchName: branch.branchName || null,
          amount: toMoney(branch.salary),
        }))
        .filter((branch) => branch.amount > 0);

      if (requestedBranchId) {
        const selected = allocations.filter(
          (branch) => branch.branchId === requestedBranchId
        );
        if (selected.length > 0) {
          allocations = selected;
        } else if (allocations.every((branch) => !branch.branchId)) {
          // Старые данные без филиала: уважаем явно выбранный филиал.
          allocations = [
            { branchId: requestedBranchId, branchName: null, amount: totalAmount },
          ];
        } else {
          allocations = [];
        }
      } else if (allocations.length === 0) {
        allocations = [
          { branchId: null, branchName: null, amount: totalAmount },
        ];
      }

      if (allocations.length === 0) {
        skipped += 1;
        continue;
      }

      const existingRows = (
        await FinanceTransaction.findAll({
          where: {
            tenantId: tid,
            source: 'salary',
            period,
          },
        })
      ).filter(
        (row) =>
          String(row.sourceId || '') === String(teacher.teacherId) ||
          (!row.sourceId &&
            String(row.comment || '').includes(teacher.teacherName))
      );

      const pending = allocations.slice();

      for (const existing of existingRows) {
        if (existing.branchId) {
          const matchIndex = pending.findIndex(
            (branch) =>
              branch.branchId === existing.branchId &&
              Math.abs(branch.amount - toMoney(existing.amount)) < 1
          );
          if (matchIndex >= 0) pending.splice(matchIndex, 1);
          else skipped += 1;
        } else {
          // Старое начисление без филиала: если сумма совпадает
          // с одной из веток — просто проставляем филиал.
          const matchIndex = pending.findIndex(
            (branch) =>
              branch.branchId &&
              Math.abs(branch.amount - toMoney(existing.amount)) < 1
          );
          if (matchIndex >= 0) {
            existing.branchId = pending[matchIndex].branchId;
            existing.sourceId = teacher.teacherId;
            await existing.save();
            updated += 1;
            pending.splice(matchIndex, 1);
          } else {
            skipped += 1;
          }
        }
      }

      for (const branch of pending) {
        await FinanceTransaction.create({
          tenantId: tid,
          branchId: branch.branchId,
          type: 'expense',
          categoryId: category.id,
          amount: branch.amount,
          occurredAt: bounds.to,
          method: 'other',
          comment: `Зарплата: ${teacher.teacherName} за ${period}${
            branch.branchName ? ` (${branch.branchName})` : ''
          }`,
          source: 'salary',
          sourceId: teacher.teacherId,
          period,
          createdBy: req.user.id,
        });
        created += 1;
        total += branch.amount;
      }
    }

    res.json({
      success: true,
      period,
      created,
      skipped,
      updated,
      total: toMoney(total),
      message: `Начислено зарплат: ${created} (пропущено ${skipped}, обновлено ${updated}), сумма ${toMoney(total)} ₽`,
    });
  } catch (error) {
    next(error);
  }
};
