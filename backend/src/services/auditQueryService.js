const { Op, fn, col } = require('sequelize');
const { AuditLog } = require('../models');

function positiveInt(value, fallback, max) {
  const number = Number.parseInt(value, 10);
  if (!Number.isFinite(number) || number < 1) return fallback;
  return Math.min(number, max);
}

function buildWhere({ tenantId, action, entityType, entityId, actorId, result, from, to, search }) {
  const where = {};
  if (tenantId) where.tenant_id = tenantId;
  if (action) where.action = { [Op.like]: `%${String(action).slice(0, 128)}%` };
  if (entityType) where.entity_type = String(entityType).slice(0, 64);
  if (entityId) where.entity_id = String(entityId).slice(0, 64);
  if (actorId) where.actor_id = String(actorId);
  if (result === 'success' || result === 'failure') where.result = result;

  if (from || to) {
    where.created_at = {};
    if (from) {
      const raw = String(from);
      const fromDate = new Date(
        /^\d{4}-\d{2}-\d{2}$/.test(raw)
          ? `${raw}T00:00:00.000Z`
          : raw
      );
      if (!Number.isNaN(fromDate.getTime())) where.created_at[Op.gte] = fromDate;
    }
    if (to) {
      const raw = String(to);
      const toDate = new Date(
        /^\d{4}-\d{2}-\d{2}$/.test(raw)
          ? `${raw}T23:59:59.999Z`
          : raw
      );
      if (!Number.isNaN(toDate.getTime())) where.created_at[Op.lte] = toDate;
    }
    if (!Object.keys(where.created_at).length) delete where.created_at;
  }

  const term = String(search || '').trim();
  if (term) {
    const like = `%${term.slice(0, 100)}%`;
    where[Op.or] = [
      { action: { [Op.like]: like } },
      { actor_name: { [Op.like]: like } },
      { entity_id: { [Op.like]: like } },
      { request_id: { [Op.like]: like } },
      { ip: { [Op.like]: like } },
    ];
  }

  return where;
}

async function listAuditLogs(query = {}, tenantId = null) {
  const page = positiveInt(query.page, 1, 1000000);
  const limit = positiveInt(query.limit, 25, 100);
  const where = buildWhere({
    tenantId,
    action: query.action,
    entityType: query.entityType,
    entityId: query.entityId,
    actorId: query.actorId,
    result: query.result,
    from: query.from,
    to: query.to,
    search: query.search,
  });

  const { rows, count } = await AuditLog.findAndCountAll({
    where,
    order: [['created_at', 'DESC']],
    limit,
    offset: (page - 1) * limit,
  });

  return {
    data: rows,
    pagination: {
      page,
      limit,
      total: count,
      pages: Math.max(1, Math.ceil(count / limit)),
    },
  };
}

async function getAuditStats(query = {}, tenantId = null) {
  const where = buildWhere({
    tenantId,
    action: query.action,
    entityType: query.entityType,
    entityId: query.entityId,
    actorId: query.actorId,
    result: query.result,
    from: query.from,
    to: query.to,
    search: query.search,
  });

  const [total, failures, uniqueActors, topActions] = await Promise.all([
    AuditLog.count({ where }),
    AuditLog.count({ where: { ...where, result: 'failure' } }),
    AuditLog.count({ where, distinct: true, col: 'actor_id' }),
    AuditLog.findAll({
      where,
      attributes: [
        'action',
        [fn('COUNT', col('id')), 'count'],
      ],
      group: ['action'],
      order: [[fn('COUNT', col('id')), 'DESC']],
      limit: 8,
      raw: true,
    }),
  ]);

  return {
    total,
    failures,
    uniqueActors,
    topActions: topActions.map((row) => ({
      action: row.action,
      count: Number(row.count) || 0,
    })),
  };
}

module.exports = { buildWhere, listAuditLogs, getAuditStats };
