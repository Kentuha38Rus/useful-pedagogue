'use strict';

/**
 * Полная очистка операционных данных центра.
 *
 * Сохраняются:
 *   - Users (все пользователи);
 *   - Children (все дети);
 *   - Groups и Courses;
 *   - ChildGroups (связи детей с группами);
 *   - branches (филиалы, на которые ссылаются группы);
 *   - tenants (без них пользователи и дети потеряют привязку);
 *   - SequelizeMeta (служебная таблица миграций).
 *
 * Удаляется: занятия, посещаемость, ответы на занятия, финансы, имущество,
 * чаты, уведомления и push-подписки.
 *
 * Запуск:
 *   --dry-run  — только показать количество строк;
 *   --yes      — реально удалить.
 *
 * В production дополнительно нужен ALLOW_DANGEROUS_SCRIPTS=1.
 * ПЕРЕД ЗАПУСКОМ ОБЯЗАТЕЛЬНО СДЕЛАЙТЕ БЭКАП.
 */

const { sequelize } = require('../models');

const KEEP = [
  'Users',
  'Children',
  'Groups',
  'Courses',
  'ChildGroups',
  'branches',
  'tenants',
  'SequelizeMeta',
];

// Порядок важен из-за внешних ключей.
const DELETE_ORDER = [
  'inventory_issues',
  'inventory_movements',
  'inventory_balances',
  'inventory_units',
  'inventory_items',
  'inventory_categories',
  'lesson_responses',
  'notifications',
  'push_subscriptions',
  'messages',
  'finance_payments',
  'finance_charges',
  'finance_transactions',
  'finance_categories',
  'Attendances',
  'Lessons',
];

const tableCount = async (table) => {
  try {
    const [rows] = await sequelize.query(
      `SELECT COUNT(*)::int AS count FROM "${table}"`
    );
    return rows[0]?.count ?? 0;
  } catch (error) {
    if (error?.parent?.code === '42P01') return null; // таблицы нет
    throw error;
  }
};

async function main() {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has('--dry-run');
  const confirmed = args.has('--yes');

  if (!dryRun && !confirmed) {
    console.error('Укажите --dry-run или --yes');
    process.exit(2);
  }
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.ALLOW_DANGEROUS_SCRIPTS !== '1'
  ) {
    console.error(
      'В production нужен ALLOW_DANGEROUS_SCRIPTS=1 и предварительный бэкап'
    );
    process.exit(2);
  }

  console.log(
    dryRun
      ? '=== DRY-RUN: данные НЕ удаляются ==='
      : '=== ОЧИСТКА ОПЕРАЦИОННЫХ ДАННЫХ ==='
  );
  console.log('Сохраняются:', KEEP.join(', '));

  const before = {};
  for (const table of KEEP) before[table] = await tableCount(table);

  const rows = {};
  for (const table of DELETE_ORDER) {
    rows[table] = await tableCount(table);
  }

  console.log('\nБудет удалено:');
  for (const table of DELETE_ORDER) {
    console.log(
      `  ${table}: ${rows[table] === null ? 'таблицы нет' : rows[table]}`
    );
  }
  console.log('\nОстанется:');
  for (const table of KEEP) {
    console.log(`  ${table}: ${before[table]}`);
  }

  if (dryRun) {
    console.log('\nDRY-RUN завершён. Ничего не изменено.');
    return;
  }

  await sequelize.transaction(async (transaction) => {
    for (const table of DELETE_ORDER) {
      if (rows[table] === null) continue;
      await sequelize.query(`DELETE FROM "${table}"`, { transaction });
    }

    const after = {};
    for (const table of KEEP) after[table] = await tableCount(table);

    for (const table of KEEP) {
      if (Number(before[table]) !== Number(after[table])) {
        throw new Error(
          `Откат: изменилось количество ${table}: ${before[table]} → ${after[table]}`
        );
      }
    }
  });

  console.log('\nГотово. Пользователи, дети и тенанты сохранены.');
}

main()
  .catch((error) => {
    console.error('Ошибка очистки:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sequelize.close().catch(() => {});
  });
