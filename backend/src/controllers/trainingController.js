const { sequelize } = require('../models');
const { requireTenant } = require('../utils/helpers');

// Порядок удаления: сначала зависимые таблицы, в конце — пользователи и тенант.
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

/**
 * POST /api/training/finish
 * Удаляет ранее созданный тестовый центр (режим обучения отключён,
 * эндпоинт нужен только для автоматической уборки после возврата).
 */
exports.finish = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    const role = req.effectiveRole || req.user.role;
    if (role !== 'admin') {
      return res.status(403).json({ message: 'Только администратор может удалить тестовый центр' });
    }
    const isTraining = Boolean(
      req.tenant && req.tenant.settings && req.tenant.settings.isTraining
    );
    if (!isTraining) {
      return res.status(403).json({ message: 'Это не тестовый центр' });
    }

    await sequelize.transaction(async (transaction) => {
      for (const [table, column] of WIPE_TABLES) {
        await sequelize.query(
          `DELETE FROM "${table}" WHERE "${column}" = :tid`,
          { replacements: { tid }, transaction }
        );
      }
      await sequelize.query('DELETE FROM tenants WHERE id = :tid', {
        replacements: { tid },
        transaction,
      });
    });

    res.json({ success: true, message: 'Тестовый центр удалён' });
  } catch (error) {
    next(error);
  }
};
