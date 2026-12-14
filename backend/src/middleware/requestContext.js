const { randomUUID } = require('crypto');

/**
 * Единый request id для логов, ошибок и журнала аудита.
 * Если клиент/nginx прислал X-Request-Id — используем его, иначе генерируем.
 */
module.exports = (req, res, next) => {
  const incoming = req.headers['x-request-id'];
  const candidate =
    typeof incoming === 'string' &&
    /^[a-zA-Z0-9._:-]{8,64}$/.test(incoming)
      ? incoming
      : randomUUID();

  req.requestId = candidate;
  res.setHeader('X-Request-Id', candidate);
  next();
};
