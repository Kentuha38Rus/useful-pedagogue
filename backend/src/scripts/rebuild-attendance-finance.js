'use strict';

/**
 * Однократный пересчёт финансов по посещаемости за месяц:
 *   - удаляет старые месячные автоначисления;
 *   - создаёт начисления и оплаты по каждому занятию;
 *   - создаёт зарплату по каждому занятию.
 *
 * Запуск:
 *   --period=2026-12 --dry-run
 *   --period=2026-12 --yes
 *
 * В production нужен ALLOW_DANGEROUS_SCRIPTS=1.
 * Перед запуском сделайте бэкап.
 */

const { sequelize, Tenant, Group, User } = require('../models');
const {
  syncGroupCharges,
  syncTeacherSalary,
} = require('../services/financeAutomationService');

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

async function main() {
  const args = process.argv.slice(2);
  const periodArg = args.find((arg) => arg.startsWith('--period='));
  const period = periodArg ? periodArg.slice('--period='.length) : '';
  const dryRun = args.includes('--dry-run');
  const confirmed = args.includes('--yes');

  if (!MONTH_RE.test(period)) {
    console.error('Укажите месяц: --period=ГГГГ-ММ');
    process.exit(2);
  }
  if (!dryRun && !confirmed) {
    console.error('Укажите --dry-run или --yes');
    process.exit(2);
  }
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.ALLOW_DANGEROUS_SCRIPTS !== '1'
  ) {
    console.error('В production нужен ALLOW_DANGEROUS_SCRIPTS=1 и бэкап');
    process.exit(2);
  }

  const tenants = await Tenant.findAll({ attributes: ['id', 'name'] });
  let groupsCount = 0;
  let teachersCount = 0;

  for (const tenant of tenants) {
    const groups = await Group.findAll({
      where: { tenantId: tenant.id },
      attributes: ['id', 'name'],
    });
    const teachers = await User.findAll({
      where: {
        tenantId: tenant.id,
        role: 'teacher',
      },
      attributes: ['id', 'name'],
    });
    groupsCount += groups.length;
    teachersCount += teachers.length;

    console.log(
      `${tenant.name}: групп ${groups.length}, преподавателей ${teachers.length}`
    );
    if (dryRun) continue;

    for (const group of groups) {
      await syncGroupCharges({
        tenantId: tenant.id,
        groupId: group.id,
        period,
        createdBy: null,
      });
    }
    for (const teacher of teachers) {
      await syncTeacherSalary({
        tenantId: tenant.id,
        period,
        teacherId: teacher.id,
        createdBy: null,
      });
    }
  }

  console.log(
    dryRun
      ? `DRY-RUN: ${groupsCount} групп, ${teachersCount} преподавателей. Ничего не изменено.`
      : `Готово: обработано групп ${groupsCount}, преподавателей ${teachersCount}.`
  );
}

main()
  .catch((error) => {
    console.error('Ошибка пересчёта:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sequelize.close().catch(() => {});
  });
