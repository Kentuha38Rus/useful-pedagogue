const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Tenant, User, sequelize } = require('../models');
const { accessSecret, algorithm } = require('../config/jwt');
const { requireTenant } = require('../utils/helpers');

const TRAINING_TOKEN_TTL = '8h';
const TRAINING_PREFIX = 'training-';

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

const isTrainingTenant = (tenant) =>
  Boolean(tenant && tenant.settings && tenant.settings.isTraining);

async function findTrainingTenant(ownerUserId) {
  return Tenant.findOne({ where: { slug: `${TRAINING_PREFIX}${ownerUserId}` } });
}

/**
 * POST /api/training/start
 * Создаёт (или переиспользует) тестовый центр и выдаёт токен его администратора.
 */
exports.start = async (req, res, next) => {
  try {
    const realTenantId = requireTenant(req);
    if (req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Обучение доступно администратору центра' });
    }
    if (isTrainingTenant(req.tenant)) {
      return res.status(400).json({ message: 'Вы уже в тестовом центре' });
    }

    let tenant = await findTrainingTenant(req.user.id);
    if (!tenant) {
      tenant = await Tenant.create({
        slug: `${TRAINING_PREFIX}${req.user.id}`,
        name: 'Тестовый центр',
        status: 'trial',
        plan: 'basic',
        settings: {
          isTraining: true,
          ownerUserId: req.user.id,
          realTenantId,
        },
      });
    } else if (tenant.status === 'suspended') {
      await tenant.update({ status: 'trial' });
    }

    let admin = await User.findOne({
      where: { tenantId: tenant.id, role: 'admin' },
    });

    if (!admin) {
      const passwordHash = await bcrypt.hash(crypto.randomUUID(), 10);
      admin = await User.create({
        tenantId: tenant.id,
        email: `${TRAINING_PREFIX}${tenant.id}@example.com`,
        name: 'Администратор обучения',
        passwordHash,
        role: 'admin',
      });
    }

    const payload = {
      id: admin.id,
      email: admin.email,
      role: admin.role,
      tid: tenant.id,
      jti: crypto.randomUUID(),
    };
    const token = jwt.sign(payload, accessSecret, {
      expiresIn: TRAINING_TOKEN_TTL,
      algorithm,
    });

    res.json({
      success: true,
      token,
      realUserId: req.user.id,
      realTenantId,
      tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug },
      user: { id: admin.id, name: admin.name },
      expiresIn: TRAINING_TOKEN_TTL,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/training/finish
 * Удаляет тестовый центр вместе со всеми тестовыми данными.
 */
exports.finish = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    if (!isTrainingTenant(req.tenant)) {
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

/**
 * GET /api/training/status
 * Для реального админа — есть ли уже тестовый центр; для тестового — режим обучения.
 */
exports.status = async (req, res, next) => {
  try {
    const tid = requireTenant(req);
    if (isTrainingTenant(req.tenant)) {
      return res.json({
        mode: 'training',
        tenant: { id: req.tenant.id, name: req.tenant.name },
      });
    }

    const tenant = await findTrainingTenant(req.user.id);
    res.json({
      mode: 'real',
      hasTrainingTenant: Boolean(tenant),
      tenant: tenant ? { id: tenant.id, name: tenant.name } : null,
    });
  } catch (error) {
    next(error);
  }
};
