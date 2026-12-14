const auditService = require('../services/auditService');
const logger = require('../utils/logger');

/**
 * Пишет журнал действий после завершения запроса.
 *
 * Важно: аудит не должен влиять на основной ответ. Поэтому все ошибки
 * логируются, но не пробрасываются в next().
 *
 * Логируются:
 *  - изменения (POST/PUT/PATCH/DELETE) от admin/teacher/platform_admin;
 *  - чувствительные просмотры (карточка ребёнка, пользователь, группа,
 *    реестр согласий, журнал аудита).
 *
 * Не логируются: действия родителей, auth-роуты (для них есть отдельные
 * события в authController), служебные health-запросы.
 */
module.exports = (req, res, next) => {
  const originalJson = res.json.bind(res);

  res.json = (body) => {
    try {
      const id =
        body?.id ||
        body?.data?.id ||
        body?.user?.id ||
        body?.log?.id ||
        null;
      if (id) res.locals.auditEntityId = String(id);
    } catch (_) {
      /* не мешаем ответу */
    }
    return originalJson(body);
  };

  res.on('finish', () => {
    try {
      if (!auditService.shouldAuditRequest(req)) return;

      const classified = auditService.classifyRequest(req);
      const statusCode = res.statusCode || null;
      const result = statusCode && statusCode < 400 ? 'success' : 'failure';
      const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);

      auditService
        .log({
          req,
          action: classified.action,
          entityType: classified.entityType,
          entityId: res.locals.auditEntityId || classified.entityId,
          changes: isMutation ? req.body : null,
          metadata: {
            method: req.method,
            route: classified.route,
            queryKeys: Object.keys(req.query || {}),
          },
          statusCode,
          result,
          errorMessage: res.locals.auditError || null,
        })
        .catch(() => {});
    } catch (error) {
      logger.error(`[audit] middleware error: ${error.message}`);
    }
  });

  next();
};
