const { AuditLog } = require('../models');
const logger = require('../utils/logger');
const AUDIT_ROLES = new Set(['admin', 'teacher', 'platform_admin']);

const SENSITIVE_READ = [
  /^\/api\/children\/[^/]+$/,
  /^\/api\/admin\/users\/[^/]+$/,
  /^\/api\/groups\/[^/]+$/,
  /^\/api\/admin\/consents$/,
  /^\/api\/admin\/audit-logs$/,
];

const SENSITIVE_KEY = /^(password|passwordHash|token|refreshToken|accessToken|secret|twoFactorSecret|twoFactorRecoveryCodes|recoveryCode|recoveryCodes|challengeToken|authorization|code|otp|totp)$/i;
const PII_KEY = /^(name|fullName|fio|email|phone|address|birth|birthDate|birthday|passport|snils|inn|diagnos|diagnosis|allerg|allergy|medical|health|note|notes|comment|content|message|text|description|photo|video|amount|sum|price|salary|payment|charge|balance)$/i;

const METHOD_VERB = {
  GET: 'view',
  POST: 'create',
  PUT: 'update',
  PATCH: 'update',
  DELETE: 'delete',
};

function getClientIp(req) {
  const forwarded = req.headers?.['x-forwarded-for'];
  return String(
    (Array.isArray(forwarded) ? forwarded[0] : forwarded) || req.ip || ''
  )
    .split(',')[0]
    .trim()
    .slice(0, 45);
}

function maskIdentifier(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  const at = text.indexOf('@');
  if (at > 0) {
    return `${text.slice(0, 2)}***${text.slice(at)}`;
  }
  return text.length <= 2 ? '***' : `${text.slice(0, 2)}***`;
}

function sanitizeValue(value, key = '', depth = 0) {
  if (value === null || value === undefined) return value;
  if (SENSITIVE_KEY.test(key)) return '[redacted]';
  if (PII_KEY.test(key)) return '[redacted]';
  if (depth > 4) return '[too deep]';
  if (typeof value === 'string') {
    return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeValue(item, key, depth + 1));
  }
  if (typeof value === 'object') {
    const result = {};
    for (const [childKey, childValue] of Object.entries(value).slice(0, 60)) {
      result[childKey] = sanitizeValue(childValue, childKey, depth + 1);
    }
    return result;
  }
  return '[unknown]';
}

function sanitizePayload(value) {
  if (value === null || value === undefined) return null;
  const result = sanitizeValue(value);
  return result && typeof result === 'object' && Object.keys(result).length
    ? result
    : null;
}

function isSensitiveRead(req) {
  if (req.method !== 'GET') return false;
  const route = `${req.baseUrl || ''}${req.path || ''}`;
  return SENSITIVE_READ.some((pattern) => pattern.test(route));
}

function shouldAuditRequest(req) {
  const user = req.user;
  if (!user) return false;
  const role = req.effectiveRole || user.role;
  if (!AUDIT_ROLES.has(role)) return false;
  if ((req.baseUrl || '').startsWith('/api/auth')) return false;

  const mutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
  return mutating || isSensitiveRead(req);
}

function classifyRequest(req) {
  const method = String(req.method || '').toUpperCase();
  const route = `${req.baseUrl || ''}${req.route?.path || req.path || ''}`;
  const segments = route
    .replace(/^\/api\/?/, '')
    .split('/')
    .filter(Boolean)
    .filter((segment) => !segment.startsWith(':'))
    .filter((segment) => segment !== 'admin' && segment !== 'platform')
    .filter((segment) => !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(segment))
    .filter((segment) => !/^\d+$/.test(segment));

  const entityType = segments[0] || 'system';
  const resource = segments.slice(1).join('.');
  const verb = METHOD_VERB[method] || method.toLowerCase();
  const action = resource
    ? `${entityType}.${resource}`
    : `${entityType}.${verb}`;

  const params = req.params || {};
  const paramValue = Object.values(params).find(
    (value) => value !== undefined && value !== null && String(value).length
  );

  return {
    action: action.slice(0, 128),
    entityType: entityType.slice(0, 64),
    entityId: paramValue ? String(paramValue).slice(0, 64) : null,
    route,
  };
}

async function log({
  req,
  action,
  entityType = null,
  entityId = null,
  entityLabel = null,
  result = null,
  statusCode = null,
  changes = null,
  metadata = null,
  errorMessage = null,
  actor = null,
  tenantId = null,
  tenantName = null,
} = {}) {
  try {
    const effectiveActor = actor || req?.user || null;
    const request = req || {};
    const resolvedStatus =
      statusCode ?? (Number.isInteger(request.res?.statusCode) ? request.res.statusCode : null);
    const resolvedResult =
      result ||
      (resolvedStatus !== null && resolvedStatus < 400 ? 'success' : 'failure');

    const resolvedTenantId =
      tenantId ||
      request.tenantId ||
      effectiveActor?.tenantId ||
      null;
    const resolvedTenantName =
      tenantName ||
      request.tenant?.name ||
      effectiveActor?.tenant?.name ||
      null;

    await AuditLog.create({
      tenant_id: resolvedTenantId,
      tenant_name: resolvedTenantName
        ? String(resolvedTenantName).slice(0, 255)
        : null,
      actor_id: effectiveActor?.id || null,
      actor_name: effectiveActor?.name
        ? String(effectiveActor.name).slice(0, 255)
        : null,
      actor_role: effectiveActor?.role || null,
      effective_role: request.effectiveRole || effectiveActor?.role || null,
      action: String(action || 'unknown').slice(0, 128),
      entity_type: entityType ? String(entityType).slice(0, 64) : null,
      entity_id: entityId ? String(entityId).slice(0, 64) : null,
      entity_label: entityLabel
        ? String(entityLabel).slice(0, 255)
        : null,
      result: resolvedResult,
      status_code: resolvedStatus,
      ip: getClientIp(request) || null,
      user_agent: request.headers?.['user-agent']
        ? String(request.headers['user-agent']).slice(0, 512)
        : null,
      request_id: request.requestId
        ? String(request.requestId).slice(0, 64)
        : null,
      changes: sanitizePayload(changes),
      metadata: sanitizePayload({
        ...(metadata || {}),
        route: metadata?.route || null,
        impersonating: Boolean(request.impersonating),
        effectiveRole: request.effectiveRole || null,
      }),
      error_message: errorMessage
        ? String(errorMessage).slice(0, 1000)
        : null,
    });
  } catch (error) {
    // Аудит никогда не должен ломать основной запрос.
    logger.error(`[audit] failed to write log: ${error.message}`);
  }
}

async function logRequest(req, overrides = {}) {
  const classified = classifyRequest(req);
  return log({
    req,
    ...overrides,
    action: overrides.action || classified.action,
    entityType: overrides.entityType || classified.entityType,
    entityId:
      overrides.entityId ||
      req.res?.locals?.auditEntityId ||
      classified.entityId,
    entityLabel: overrides.entityLabel || null,
    changes: overrides.changes || req.body || null,
    metadata: {
      ...(overrides.metadata || {}),
      method: req.method,
      route: classified.route,
    },
  });
}

module.exports = {
  AUDIT_ROLES,
  getClientIp,
  maskIdentifier,
  sanitizeValue,
  sanitizePayload,
  classifyRequest,
  isSensitiveRead,
  shouldAuditRequest,
  log,
  logRequest,
};
