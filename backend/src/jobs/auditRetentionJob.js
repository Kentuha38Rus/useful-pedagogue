const { Op } = require('sequelize');
const { AuditLog } = require('../models');
const logger = require('../utils/logger');

const RETENTION_DAYS = Math.max(
  1,
  Number.parseInt(process.env.AUDIT_LOG_RETENTION_DAYS || '365', 10) || 365
);
const DAY_MS = 24 * 60 * 60 * 1000;

async function cleanup() {
  try {
    const cutoff = new Date(Date.now() - RETENTION_DAYS * DAY_MS);
    const deleted = await AuditLog.destroy({
      where: { created_at: { [Op.lt]: cutoff } },
    });
    if (deleted > 0) {
      logger.info(
        `[audit] retention cleanup: removed ${deleted} records older than ${RETENTION_DAYS} days`
      );
    }
    return deleted;
  } catch (error) {
    logger.error(`[audit] retention cleanup failed: ${error.message}`);
    return 0;
  }
}

function start() {
  // Не тормозим старт приложения; первый прогон — через 5 минут.
  const first = setTimeout(cleanup, 5 * 60 * 1000);
  if (typeof first.unref === 'function') first.unref();

  const timer = setInterval(cleanup, DAY_MS);
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
}

module.exports = { cleanup, start, RETENTION_DAYS };
